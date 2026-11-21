// info WebKit 离线更新核心：仅在来源版本变化且期望/降级策略允许时执行安装
// info 同版本、不满足期望与未授权降级都显式拒绝，不伪造更新

import { installWebkitFromSource } from './browserWebkitInstallCore';
import {
  readWebkitLifecycle,
  resolveWebkitInstallTarget,
  validateWebkitSource,
} from './browserWebkitInstallSourceCore';
import type { WebkitInstallMetadata } from './browserWebkitLifecycleCore';
import type {
  WebkitInstallOptions,
  WebkitSourceFailure,
} from './browserWebkitInstallTypes';
import {
  compareWebkitVersions,
  normalizeWebkitVersion,
} from './browserWebkitVersionCore';

/** 更新选项 */
export interface WebkitUpdateOptions extends WebkitInstallOptions {
  /** 是否允许降级到较低版本 */
  allowDowngrade?: boolean;
}

/** 更新原因 */
export type WebkitUpdateReason =
  | 'updated'
  | 'same-version'
  | 'host-missing'
  | 'host-unavailable'
  | 'downgrade-rejected'
  | 'expected-version-mismatch'
  | WebkitSourceFailure
  | 'staging-failed'
  | 'publish-failed'
  | 'verify-failed'
  | 'install-failed';

/** 更新结果 */
export interface WebkitUpdateResult {
  /** updated 已更新；skipped 同版本跳过；failed 失败；needs-install 需先安装 */
  status: 'updated' | 'skipped' | 'failed' | 'needs-install';
  /** 显式原因 */
  reason: WebkitUpdateReason;
  /** 安装目录 */
  installDir: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
  /** 更新后版本 */
  version?: string;
  /** 上一版本 */
  previousVersion?: string;
  /** 更新后主机路径 */
  hostPath?: string;
  /** 诊断细节 */
  detail?: string;
}

/** 构造来源校验失败结果 */
function sourceFailureResult(
  source: { failure?: WebkitSourceFailure; detail?: string },
  input: { installDir: string; metadata: WebkitInstallMetadata },
): WebkitUpdateResult {
  return {
    status: 'failed',
    reason: source.failure ?? 'source-version-unavailable',
    installDir: input.installDir,
    metadata: input.metadata,
    ...(source.detail ? { detail: source.detail } : {}),
  };
}

/** 从来源目录离线更新 WebKit 主机 */
export async function updateWebkitFromSource(
  options: WebkitUpdateOptions,
): Promise<WebkitUpdateResult> {
  /** 安装目标 */
  const target = resolveWebkitInstallTarget(options);
  /** 更新前生命周期 */
  const before = await readWebkitLifecycle(target, options.versionTimeoutMs);
  if (!before.available) {
    return {
      status: 'needs-install',
      reason: before.failure === 'missing' ? 'host-missing' : 'host-unavailable',
      installDir: target.installDir,
      metadata: before.metadata,
      ...(before.detail ? { detail: before.detail } : {}),
    };
  }
  /** 来源校验结果 */
  const source = await validateWebkitSource({
    sourceDir: options.sourceDir,
    installDir: target.installDir,
    platform: target.platform,
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (!source.ok || !source.version) {
    return sourceFailureResult(source, {
      installDir: target.installDir,
      metadata: before.metadata,
    });
  }
  /** 来源真实版本 */
  const sourceVersion = source.version;
  /** 已安装真实版本 */
  const installedVersion = before.version
    ? normalizeWebkitVersion(before.version)
    : before.metadata.recordedVersion
      ? normalizeWebkitVersion(before.metadata.recordedVersion)
      : undefined;
  if (!installedVersion) {
    return {
      status: 'needs-install',
      reason: 'host-unavailable',
      installDir: target.installDir,
      metadata: before.metadata,
      detail: '已安装主机未返回可比较版本',
    };
  }
  if (compareWebkitVersions(sourceVersion, installedVersion) === 0) {
    return {
      status: 'skipped',
      reason: 'same-version',
      version: sourceVersion,
      installDir: target.installDir,
      metadata: before.metadata,
      ...(before.executablePath ? { hostPath: before.executablePath } : {}),
    };
  }
  /** 生效的期望版本，调用方显式入参优先 */
  const requiredExpected = options.expectedVersion ?? before.metadata.expectedVersion;
  if (
    requiredExpected &&
    normalizeWebkitVersion(requiredExpected) !== sourceVersion
  ) {
    return {
      status: 'failed',
      reason: 'expected-version-mismatch',
      version: sourceVersion,
      installDir: target.installDir,
      metadata: before.metadata,
      detail: `期望版本 ${requiredExpected} 与来源版本 ${sourceVersion} 不一致`,
    };
  }
  if (compareWebkitVersions(sourceVersion, installedVersion) < 0 && options.allowDowngrade !== true) {
    return {
      status: 'failed',
      reason: 'downgrade-rejected',
      version: sourceVersion,
      previousVersion: installedVersion,
      installDir: target.installDir,
      metadata: before.metadata,
      detail: `来源版本 ${sourceVersion} 低于已安装版本 ${installedVersion}`,
    };
  }
  /** 安装结果 */
  const installed = await installWebkitFromSource({
    sourceDir: source.sourceDir,
    installDir: target.installDir,
    platform: target.platform,
    force: true,
    expectedVersion: sourceVersion,
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (installed.status === 'failed') {
    /** 更新失败原因 */
    const reason: WebkitUpdateReason =
      installed.reason === 'installed' || installed.reason === 'same-version'
        ? 'install-failed'
        : installed.reason;
    return {
      status: 'failed',
      reason,
      version: installed.version ?? sourceVersion,
      installDir: target.installDir,
      metadata: installed.metadata,
      ...(installed.detail ? { detail: installed.detail } : {}),
    };
  }
  if (installed.status === 'skipped') {
    return {
      status: 'skipped',
      reason: 'same-version',
      version: installed.version ?? sourceVersion,
      installDir: target.installDir,
      metadata: installed.metadata,
    };
  }
  return {
    status: 'updated',
    reason: 'updated',
    version: installed.version ?? sourceVersion,
    previousVersion: installed.previousVersion ?? installedVersion,
    installDir: target.installDir,
    hostPath: installed.hostPath ?? target.hostPath,
    metadata: installed.metadata,
  };
}

// info WebKit 安装服务结果映射：把底层安装/更新/生命周期结果转换为服务结果与状态

import { join } from 'node:path';
import { ABKIT_VERSION_FILE } from './browserWebkitCore';
import type {
  WebkitInstallMetadata,
  WebkitLifecycle,
} from './browserWebkitLifecycleCore';
import type {
  WebkitInstallResult,
  WebkitInstallTarget,
} from './browserWebkitInstallTypes';
import type { WebkitUpdateResult } from './browserWebkitUpdateCore';
import type {
  WebkitInstallerCompleted,
  WebkitInstallerFailure,
  WebkitInstallerNeedsInstall,
  WebkitInstallerOperation,
  WebkitInstallerProgress,
  WebkitInstallerResult,
  WebkitInstallerStatus,
} from './browserWebkitInstallerServiceTypes';

/** 构造最小安装元数据 */
export function minimalMetadata(target: WebkitInstallTarget): WebkitInstallMetadata {
  return {
    installDir: target.installDir,
    versionFile: join(target.installDir, ABKIT_VERSION_FILE),
  };
}

/** 操作对应的兜底失败原因 */
export function operationFailureReason(
  operation: WebkitInstallerOperation,
): WebkitInstallerFailure['reason'] {
  if (operation === 'update') {
    return 'update-failed';
  }
  if (operation === 'rollback') {
    return 'rollback-failed';
  }
  return 'install-failed';
}

/** 构造并发拒绝失败结果 */
export function busyFailure(
  target: WebkitInstallTarget,
  active: WebkitInstallerOperation,
): WebkitInstallerFailure {
  return {
    status: 'failed',
    reason: 'operation-in-progress',
    installDir: target.installDir,
    metadata: minimalMetadata(target),
    detail: `已有 ${active} 操作进行中`,
  };
}

/** 把安装结果转换为服务结果 */
export function toInstallResult(result: WebkitInstallResult): WebkitInstallerResult {
  if (result.status === 'failed') {
    return {
      status: 'failed',
      reason: 'install-failed',
      cause: result.reason,
      installDir: result.installDir,
      metadata: result.metadata,
      ...(result.version ? { version: result.version } : {}),
      ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
      ...(result.detail ? { detail: result.detail } : {}),
    };
  }
  /** 安装完成结果 */
  const completed: WebkitInstallerCompleted = {
    status: result.status,
    reason: result.reason,
    installDir: result.installDir,
    metadata: result.metadata,
    ...(result.version ? { version: result.version } : {}),
    ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
    ...(result.hostPath ? { hostPath: result.hostPath } : {}),
    ...(result.detail ? { detail: result.detail } : {}),
  };
  return completed;
}

/** 把回滚安装结果转换为服务结果 */
export function toRollbackResult(result: WebkitInstallResult): WebkitInstallerResult {
  if (result.status === 'failed') {
    return {
      status: 'failed',
      reason: 'rollback-failed',
      cause: result.reason,
      installDir: result.installDir,
      metadata: result.metadata,
      ...(result.version ? { version: result.version } : {}),
      ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
      ...(result.detail ? { detail: result.detail } : {}),
    };
  }
  return {
    status: result.status === 'installed' ? 'rolled-back' : 'skipped',
    reason: result.reason,
    installDir: result.installDir,
    metadata: result.metadata,
    ...(result.version ? { version: result.version } : {}),
    ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
    ...(result.hostPath ? { hostPath: result.hostPath } : {}),
    ...(result.detail ? { detail: result.detail } : {}),
  };
}

/** 把更新结果转换为服务结果 */
export function toUpdateResult(result: WebkitUpdateResult): WebkitInstallerResult {
  if (result.status === 'needs-install') {
    /** 需先安装结果 */
    const needsInstall: WebkitInstallerNeedsInstall = {
      status: 'needs-install',
      reason: result.reason === 'host-missing' ? 'host-missing' : 'host-unavailable',
      installDir: result.installDir,
      metadata: result.metadata,
      ...(result.detail ? { detail: result.detail } : {}),
    };
    return needsInstall;
  }
  if (result.status === 'failed') {
    return {
      status: 'failed',
      reason: 'update-failed',
      cause: result.reason,
      installDir: result.installDir,
      metadata: result.metadata,
      ...(result.version ? { version: result.version } : {}),
      ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
      ...(result.detail ? { detail: result.detail } : {}),
    };
  }
  return {
    status: result.status,
    reason: result.reason,
    installDir: result.installDir,
    metadata: result.metadata,
    ...(result.version ? { version: result.version } : {}),
    ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
    ...(result.hostPath ? { hostPath: result.hostPath } : {}),
    ...(result.detail ? { detail: result.detail } : {}),
  };
}

/** 把生命周期转换为服务状态 */
export function toStatus(input: {
  /** 生命周期结果 */
  lifecycle: WebkitLifecycle;
  /** 是否有操作进行中 */
  busy: boolean;
  /** 进行中的操作 */
  operation: WebkitInstallerOperation | null;
  /** 进度快照 */
  progress: WebkitInstallerProgress;
}): WebkitInstallerStatus {
  /** 生命周期结果 */
  const { lifecycle } = input;
  return {
    state: lifecycle.state,
    available: lifecycle.available,
    needsInstall: lifecycle.needsInstall,
    updateNeeded: lifecycle.updateNeeded,
    installDir: lifecycle.installDir,
    busy: input.busy,
    operation: input.operation,
    progress: input.progress,
    metadata: lifecycle.metadata,
    ...(lifecycle.version ? { version: lifecycle.version } : {}),
    ...(lifecycle.executablePath ? { hostPath: lifecycle.executablePath } : {}),
    ...(lifecycle.metadata.expectedVersion
      ? { expectedVersion: lifecycle.metadata.expectedVersion }
      : {}),
    ...(lifecycle.metadata.rollback ? { rollback: lifecycle.metadata.rollback } : {}),
    ...(lifecycle.failure ? { failure: lifecycle.failure } : {}),
    ...(lifecycle.detail ? { detail: lifecycle.detail } : {}),
  };
}

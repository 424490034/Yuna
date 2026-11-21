// info WebKit 开窗安装核心：缺宿主时显式安装、过期时更新，并重新探测真实主机
// info 仅在调用方显式提供本地来源目录且允许安装时执行，绝不联网下载或静默换引擎

import { probeWebkitHost } from './browserWebkitCore';
import { resolveWebkitInstallTarget } from './browserWebkitInstallSourceCore';
import {
  createWebkitInstallerService,
  type WebkitInstallerCompleted,
  type WebkitInstallerService,
  type WebkitInstallerStatus,
} from './browserWebkitInstallerServiceCore';
import type { WebkitInstallMetadata } from './browserWebkitLifecycleCore';
import type {
  WebkitEnsureInstallOptions,
  WebkitEnsureInstallResult,
  WebkitEnsureInstallStatus,
} from './browserWebkitEnsureInstallTypes';

export type {
  WebkitEnsureInstallOptions,
  WebkitEnsureInstallResult,
  WebkitEnsureInstallStatus,
} from './browserWebkitEnsureInstallTypes';

/** 从服务状态中提取当前版本 */
function statusVersion(status: WebkitInstallerStatus): string | undefined {
  return status.version ?? status.metadata.recordedVersion;
}

/** 把安装完成状态归一为开窗安装状态 */
function completedStatus(
  status: WebkitInstallerCompleted['status'],
): WebkitEnsureInstallStatus {
  if (status === 'installed') {
    return 'installed';
  }
  if (status === 'updated' || status === 'rolled-back') {
    return 'updated';
  }
  return 'skipped';
}

/** 构造阻塞结果：缺少显式来源或未允许安装 */
function blockedResult(input: {
  /** 安装目录 */
  installDir: string;
  /** 安装元数据 */
  metadata: WebkitInstallMetadata;
  /** 诊断细节 */
  detail: string;
  /** 当前版本 */
  version?: string;
}): WebkitEnsureInstallResult {
  return {
    status: 'blocked',
    ok: false,
    installDir: input.installDir,
    metadata: input.metadata,
    detail: input.detail,
    ...(input.version ? { version: input.version } : {}),
  };
}

/** 解析安装目标与服务共用选项 */
function resolveTarget(options: WebkitEnsureInstallOptions) {
  return resolveWebkitInstallTarget({
    ...(options.installDir ? { installDir: options.installDir } : {}),
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
  });
}

/** 默认安装服务缓存：同一安装目标共享互斥状态 */
const defaultServices = new Map<string, WebkitInstallerService>();

/** 构造安装服务：优先使用调用方注入实例 */
function resolveService(
  options: WebkitEnsureInstallOptions,
  target: ReturnType<typeof resolveTarget>,
): WebkitInstallerService {
  if (options.service) {
    return options.service;
  }
  /** 服务缓存键 */
  const key = `${target.platform}:${target.installDir}`;
  /** 已缓存的默认服务 */
  const cached = defaultServices.get(key);
  if (cached) {
    return cached;
  }
  /** 新建的默认服务 */
  const service = createWebkitInstallerService({
    installDir: target.installDir,
    platform: target.platform,
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  defaultServices.set(key, service);
  return service;
}

/** 确保 WebKit 主机就绪：必要时安装或更新并重新探测 */
export async function ensureWebkitInstalled(
  options: WebkitEnsureInstallOptions = {},
): Promise<WebkitEnsureInstallResult> {
  /** 安装目标 */
  const target = resolveTarget(options);
  /** 安装服务 */
  const service = resolveService(options, target);
  /** 当前生命周期状态 */
  const status = await service.status();
  /** 当前版本 */
  const currentVersion = statusVersion(status);
  if (status.busy) {
    return {
      status: 'busy',
      ok: false,
      installDir: status.installDir,
      metadata: status.metadata,
      detail: `已有 ${status.operation ?? '安装'} 操作进行中`,
      ...(currentVersion ? { version: currentVersion } : {}),
    };
  }
  if (status.state === 'ready') {
    return {
      status: 'skipped',
      ok: true,
      installDir: status.installDir,
      metadata: status.metadata,
      detail: '已安装主机可用，无需安装或更新',
      ...(currentVersion ? { version: currentVersion } : {}),
      ...(status.hostPath ? { hostPath: status.hostPath } : {}),
    };
  }
  if (status.state === 'failed') {
    return {
      status: 'failed',
      ok: false,
      installDir: status.installDir,
      metadata: status.metadata,
      detail: status.detail ?? status.failure ?? '主机状态异常，无法自动处理',
      ...(currentVersion ? { version: currentVersion } : {}),
    };
  }
  /** 来源目录原文 */
  const sourceDir = options.sourceDir?.trim() ?? '';
  if (options.allowInstall !== true) {
    return blockedResult({
      installDir: status.installDir,
      metadata: status.metadata,
      detail: '未显式允许安装（allowInstall 必须为 true）',
      ...(currentVersion ? { version: currentVersion } : {}),
    });
  }
  if (!sourceDir) {
    return blockedResult({
      installDir: status.installDir,
      metadata: status.metadata,
      detail: '未提供显式本地来源目录，不执行安装或更新',
      ...(currentVersion ? { version: currentVersion } : {}),
    });
  }
  /** 是否需要首次安装 */
  const requiresInstall = status.needsInstall || status.state === 'missing';
  /** 安装或更新结果 */
  const result = requiresInstall
    ? await service.install({
        sourceDir,
        ...(options.expectedVersion ? { expectedVersion: options.expectedVersion } : {}),
      })
    : await service.update({
        sourceDir,
        ...(options.expectedVersion ? { expectedVersion: options.expectedVersion } : {}),
        ...(options.allowDowngrade !== undefined
          ? { allowDowngrade: options.allowDowngrade }
          : {}),
      });
  if (result.status === 'failed') {
    return {
      status: result.reason === 'operation-in-progress' ? 'busy' : 'failed',
      ok: false,
      installDir: result.installDir,
      metadata: result.metadata,
      detail: result.detail ?? result.reason,
      ...(result.version ? { version: result.version } : {}),
      ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
    };
  }
  if (result.status === 'needs-install') {
    return {
      status: 'needs-install',
      ok: false,
      installDir: result.installDir,
      metadata: result.metadata,
      detail: result.detail ?? result.reason,
    };
  }
  /** 安装或更新后重新探测真实主机 */
  const probe = await probeWebkitHost({
    configuredPath: target.hostPath,
    env: {},
    platform: target.platform,
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (!probe.available) {
    return {
      status: probe.failure === 'missing' ? 'needs-install' : 'failed',
      ok: false,
      installDir: result.installDir,
      metadata: result.metadata,
      detail: probe.detail ?? `安装后重新探测失败: ${probe.failure ?? 'unknown'}`,
      ...(result.version ? { version: result.version } : {}),
    };
  }
  /** 重探后的最终版本 */
  const finalVersion = probe.version ?? result.version;
  /** 重探后的最终主机路径 */
  const finalHostPath = probe.executablePath ?? result.hostPath;
  return {
    status: completedStatus(result.status),
    ok: true,
    installDir: result.installDir,
    metadata: result.metadata,
    ...(finalVersion ? { version: finalVersion } : {}),
    ...(finalHostPath ? { hostPath: finalHostPath } : {}),
    ...(result.previousVersion ? { previousVersion: result.previousVersion } : {}),
    ...(result.detail ? { detail: result.detail } : {}),
  };
}

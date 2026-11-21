// info WebKit 离线安装核心：串联来源校验、暂存、原子切换与生命周期元数据
// info 只从调用方提供的本地来源目录复制，不下载、不联网

import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  publishWebkitStage,
  stageWebkitSource,
  type PublishWebkitStageResult,
} from './browserWebkitInstallStageCore';
import {
  readWebkitLifecycle,
  resolveWebkitInstallTarget,
  validateWebkitSource,
} from './browserWebkitInstallSourceCore';
import type {
  WebkitInstallOptions,
  WebkitInstallResult,
} from './browserWebkitInstallTypes';
import { normalizeWebkitVersion } from './browserWebkitVersionCore';

export {
  compareWebkitVersions,
  normalizeWebkitVersion,
} from './browserWebkitVersionCore';
export {
  readWebkitLifecycle,
  resolveWebkitInstallTarget,
  validateWebkitSource,
} from './browserWebkitInstallSourceCore';
export type {
  WebkitInstallOptions,
  WebkitInstallReason,
  WebkitInstallResult,
  WebkitInstallTarget,
  WebkitSourceFailure,
  WebkitSourceValidation,
} from './browserWebkitInstallTypes';

/** 把发布失败结果转换为安装失败结果 */
function toPublishFailure(
  published: PublishWebkitStageResult,
  input: {
    /** 来源版本 */
    sourceVersion: string;
    /** 安装目录 */
    installDir: string;
  },
): WebkitInstallResult {
  return {
    status: 'failed',
    reason: published.reason ?? 'publish-failed',
    version: input.sourceVersion,
    installDir: input.installDir,
    metadata: published.metadata,
    ...(published.detail ? { detail: published.detail } : {}),
  };
}

/** 从来源目录离线安装 WebKit 主机到 ABKit 安装目录 */
export async function installWebkitFromSource(
  options: WebkitInstallOptions,
): Promise<WebkitInstallResult> {
  /** 安装目标 */
  const target = resolveWebkitInstallTarget(options);
  /** 安装前生命周期 */
  const before = await readWebkitLifecycle(target, options.versionTimeoutMs);
  /** 来源校验结果 */
  const source = await validateWebkitSource({
    sourceDir: options.sourceDir,
    installDir: target.installDir,
    platform: target.platform,
    ...(options.expectedVersion ? { expectedVersion: options.expectedVersion } : {}),
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (!source.ok || !source.version) {
    return {
      status: 'failed',
      reason: source.failure ?? 'source-version-unavailable',
      installDir: target.installDir,
      metadata: before.metadata,
      ...(source.detail ? { detail: source.detail } : {}),
    };
  }
  /** 来源真实版本 */
  const sourceVersion = source.version;
  /** 已安装真实版本 */
  const installedVersion = before.version ? normalizeWebkitVersion(before.version) : undefined;
  if (!options.force && installedVersion === sourceVersion) {
    return {
      status: 'skipped',
      reason: 'same-version',
      version: sourceVersion,
      installDir: target.installDir,
      metadata: before.metadata,
      ...(before.executablePath ? { hostPath: before.executablePath } : {}),
    };
  }
  /** 上一版本，优先采用真实探测版本 */
  const previousVersion =
    installedVersion ??
    (before.metadata.recordedVersion
      ? normalizeWebkitVersion(before.metadata.recordedVersion)
      : undefined);
  /** 暂存目录 */
  const stageDir = join(
    dirname(target.installDir),
    `.${basename(target.installDir)}.staging-${randomUUID()}`,
  );
  /** 暂存结果 */
  const staged = await stageWebkitSource({
    sourceDir: source.sourceDir,
    stageDir,
    target,
    sourceVersion,
    ...(previousVersion ? { previousVersion } : {}),
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (!staged.ok) {
    return {
      status: 'failed',
      reason: 'staging-failed',
      version: sourceVersion,
      installDir: target.installDir,
      metadata: before.metadata,
      ...(staged.detail ? { detail: staged.detail } : {}),
    };
  }
  /** 发布结果 */
  const published = await publishWebkitStage({
    stageDir,
    target,
    sourceVersion,
    ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
  });
  if (!published.ok) {
    return toPublishFailure(published, { sourceVersion, installDir: target.installDir });
  }
  return {
    status: 'installed',
    reason: 'installed',
    version: sourceVersion,
    installDir: target.installDir,
    hostPath: target.hostPath,
    metadata: published.metadata,
    ...(previousVersion ? { previousVersion } : {}),
  };
}

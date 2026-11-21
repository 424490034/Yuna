// info WebKit 安装暂存核心：复制来源到暂存目录、写入版本记录并原子切换与回滚

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { ABKIT_VERSION_FILE, probeWebkitHost } from './browserWebkitCore';
import {
  WEBKIT_EXPECTED_VERSION_FILE,
  WEBKIT_ROLLBACK_VERSION_FILE,
  type WebkitInstallMetadata,
} from './browserWebkitLifecycleCore';
import { statPathOrNull } from './browserWebkitMetadata';
import type { WebkitInstallTarget } from './browserWebkitInstallTypes';
import { readWebkitLifecycle } from './browserWebkitInstallSourceCore';
import { normalizeWebkitVersion } from './browserWebkitVersionCore';

/** 暂存参数 */
export interface StageWebkitSourceParams {
  /** 来源目录 */
  sourceDir: string;
  /** 暂存目录 */
  stageDir: string;
  /** 安装目标 */
  target: WebkitInstallTarget;
  /** 来源版本 */
  sourceVersion: string;
  /** 上一版本 */
  previousVersion?: string;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}

/** 暂存结果 */
export interface StageWebkitSourceResult {
  /** 是否暂存成功 */
  ok: boolean;
  /** 诊断细节 */
  detail?: string;
}

/** 发布参数 */
export interface PublishWebkitStageParams {
  /** 暂存目录 */
  stageDir: string;
  /** 安装目标 */
  target: WebkitInstallTarget;
  /** 来源版本 */
  sourceVersion: string;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}

/** 发布结果 */
export interface PublishWebkitStageResult {
  /** 是否发布成功 */
  ok: boolean;
  /** 发布后元数据 */
  metadata: WebkitInstallMetadata;
  /** 失败原因 */
  reason?: 'publish-failed' | 'verify-failed';
  /** 诊断细节 */
  detail?: string;
}

/** 删除目录且忽略失败 */
export async function cleanupWebkitDir(dir: string): Promise<void> {
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

/** 写入暂存目录的版本记录 */
async function writeStagedVersion(
  stageDir: string,
  version: string,
  previousVersion?: string,
): Promise<void> {
  await fs.promises.writeFile(join(stageDir, ABKIT_VERSION_FILE), `${version}\n`, 'utf8');
  if (previousVersion) {
    await fs.promises.writeFile(
      join(stageDir, WEBKIT_ROLLBACK_VERSION_FILE),
      `${previousVersion}\n`,
      'utf8',
    );
    return;
  }
  await fs.promises.rm(join(stageDir, WEBKIT_ROLLBACK_VERSION_FILE), { force: true }).catch(
    () => undefined,
  );
}

/** 把来源目录复制到暂存目录并校验暂存主机版本 */
export async function stageWebkitSource(
  params: StageWebkitSourceParams,
): Promise<StageWebkitSourceResult> {
  try {
    await fs.promises.mkdir(dirname(params.stageDir), { recursive: true });
    await fs.promises.cp(params.sourceDir, params.stageDir, {
      recursive: true,
      force: true,
    });
    if (params.target.platform !== 'win32') {
      await fs.promises.chmod(join(params.stageDir, params.target.hostName), 0o755);
    }
    await writeStagedVersion(params.stageDir, params.sourceVersion, params.previousVersion);
    /** 既有期望版本文件 */
    const expectedFile = join(params.target.installDir, WEBKIT_EXPECTED_VERSION_FILE);
    if (await statPathOrNull(expectedFile)) {
      await fs.promises.copyFile(
        expectedFile,
        join(params.stageDir, WEBKIT_EXPECTED_VERSION_FILE),
      );
    }
    /** 暂存主机真实探测结果 */
    const staged = await probeWebkitHost({
      configuredPath: join(params.stageDir, params.target.hostName),
      env: {},
      platform: params.target.platform,
      ...(params.versionTimeoutMs ? { versionTimeoutMs: params.versionTimeoutMs } : {}),
    });
    if (
      !staged.available ||
      !staged.version ||
      normalizeWebkitVersion(staged.version) !== params.sourceVersion
    ) {
      await cleanupWebkitDir(params.stageDir);
      return { ok: false, detail: staged.detail ?? '暂存主机版本验证失败' };
    }
    return { ok: true };
  } catch (error) {
    await cleanupWebkitDir(params.stageDir);
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 读取安装元数据，失败时回落到最小字段 */
async function readMetadata(
  target: WebkitInstallTarget,
  versionTimeoutMs?: number,
): Promise<WebkitInstallMetadata> {
  /** 当前生命周期 */
  const lifecycle = await readWebkitLifecycle(target, versionTimeoutMs);
  return lifecycle.metadata;
}

/** 原子切换暂存目录，失败时回滚并保留旧版本 */
export async function publishWebkitStage(
  params: PublishWebkitStageParams,
): Promise<PublishWebkitStageResult> {
  /** 安装目标 */
  const { target, stageDir, sourceVersion } = params;
  /** 旧版本目录 */
  const previous = await statPathOrNull(target.installDir);
  /** 备份目录 */
  const backupDir = join(
    dirname(target.installDir),
    `.${basename(target.installDir)}.backup-${randomUUID()}`,
  );
  /** 是否已移走旧版本 */
  let movedPrevious = false;
  try {
    if (previous) {
      await fs.promises.rename(target.installDir, backupDir);
      movedPrevious = true;
    }
    await fs.promises.rename(stageDir, target.installDir);
  } catch (error) {
    if (movedPrevious) {
      await fs.promises.rename(backupDir, target.installDir).catch(() => undefined);
    }
    await cleanupWebkitDir(stageDir);
    return {
      ok: false,
      reason: 'publish-failed',
      detail: error instanceof Error ? error.message : String(error),
      metadata: await readMetadata(target, params.versionTimeoutMs),
    };
  }
  /** 切换后的生命周期 */
  const after = await readWebkitLifecycle(target, params.versionTimeoutMs);
  if (!after.available || after.version !== sourceVersion) {
    await cleanupWebkitDir(target.installDir);
    if (movedPrevious) {
      await fs.promises.rename(backupDir, target.installDir).catch(() => undefined);
    }
    return {
      ok: false,
      reason: 'verify-failed',
      detail: after.detail ?? `安装后版本验证失败: ${after.version ?? 'unknown'}`,
      metadata: await readMetadata(target, params.versionTimeoutMs),
    };
  }
  if (movedPrevious) {
    await cleanupWebkitDir(backupDir);
  }
  return { ok: true, metadata: after.metadata };
}

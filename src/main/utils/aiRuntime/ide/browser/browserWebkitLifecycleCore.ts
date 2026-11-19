// info WebKit 生命周期：把真实主机探测与版本记录归并为 missing/stale/ready/failed
// info 只读本地文件与真实主机版本，不下载、不伪造安装；缺失与需安装显式暴露

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ABKIT_VERSION_FILE,
  probeWebkitHost,
  resolveAbkitInstallDir,
  type WebkitHostFailure,
  type WebkitHostProbeInput,
} from './browserWebkitCore';

/** 版本钉住文件名 */
export const WEBKIT_EXPECTED_VERSION_FILE = 'VERSION.expected';
/** 回滚版本记录文件名 */
export const WEBKIT_ROLLBACK_VERSION_FILE = 'VERSION.previous';

/** 生命周期状态 */
export type WebkitLifecycleState = 'missing' | 'stale' | 'ready' | 'failed';

/** 回滚指针 */
export interface WebkitRollbackPointer {
  /** 回滚目标版本 */
  version: string;
  /** 回滚版本记录文件 */
  versionFile: string;
}

/** 安装元数据 */
export interface WebkitInstallMetadata {
  /** 安装目录 */
  installDir: string;
  /** 当前版本记录文件 */
  versionFile: string;
  /** 记录版本 */
  recordedVersion?: string;
  /** 钉住版本 */
  expectedVersion?: string;
  /** 回滚指针 */
  rollback?: WebkitRollbackPointer;
}

/** 生命周期解析入参 */
export interface WebkitLifecycleInput {
  /** 真实主机探测入参 */
  probe?: WebkitHostProbeInput;
  /** 显式钉住版本，优先于版本文件 */
  expectedVersion?: string;
  /** 显式回滚版本，优先于回滚文件 */
  rollbackVersion?: string;
}

/** 生命周期结果 */
export interface WebkitLifecycle {
  /** 状态 */
  state: WebkitLifecycleState;
  /** 主机是否可用 */
  available: boolean;
  /** 是否需要安装 */
  needsInstall: boolean;
  /** 是否需要更新 */
  updateNeeded: boolean;
  /** 安装目录 */
  installDir: string;
  /** 探测版本 */
  version?: string;
  /** 主机路径 */
  executablePath?: string;
  /** 失败原因 */
  failure?: WebkitHostFailure;
  /** 诊断细节 */
  detail?: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
}

/** 归一化版本号：去掉首尾空白与前缀 v */
function normalizeVersion(value: string): string {
  return value.trim().replace(/^[vV]/, '');
}

/** 读取可选文本文件并去空白，缺失时返回 undefined */
async function readOptionalTrimmed(filePath: string): Promise<string | undefined> {
  try {
    /** 文件内容 */
    const raw = (await readFile(filePath, 'utf8')).trim();
    return raw === '' ? undefined : raw;
  } catch {
    return undefined;
  }
}

/** 解析真实主机与版本记录，得出显式生命周期 */
export async function resolveWebkitLifecycle(
  input: WebkitLifecycleInput = {},
): Promise<WebkitLifecycle> {
  /** 真实主机探测结果 */
  const probe = await probeWebkitHost(input.probe ?? {});
  /** 安装目录，缺失时回落到默认路径 */
  const installDir = probe.installDir ?? resolveAbkitInstallDir({ homeDir: input.probe?.homeDir });
  /** 当前版本记录文件路径 */
  const versionFile = probe.versionFile ?? join(installDir, ABKIT_VERSION_FILE);
  /** 期望版本原文，显式入参优先 */
  const expectedRaw = input.expectedVersion ?? (await readOptionalTrimmed(join(installDir, WEBKIT_EXPECTED_VERSION_FILE)));
  /** 回滚版本原文，显式入参优先 */
  const rollbackRaw = input.rollbackVersion ?? (await readOptionalTrimmed(join(installDir, WEBKIT_ROLLBACK_VERSION_FILE)));
  /** 归一化期望版本 */
  const expectedVersion = expectedRaw ? normalizeVersion(expectedRaw) : undefined;
  /** 归一化探测版本 */
  const probedVersion = probe.version ? normalizeVersion(probe.version) : undefined;
  /** 归一化记录版本 */
  const recordedVersion = probe.recordedVersion ? normalizeVersion(probe.recordedVersion) : undefined;
  /** 归一化回滚版本 */
  const rollbackVersion = rollbackRaw ? normalizeVersion(rollbackRaw) : undefined;
  /** 状态 */
  let state: WebkitLifecycleState;
  /** 是否需要安装 */
  let needsInstall = false;
  /** 是否需要更新 */
  let updateNeeded = false;
  if (probe.failure === 'missing') {
    state = 'missing';
    needsInstall = true;
  } else if (!probe.available) {
    state = 'failed';
  } else if (expectedVersion !== undefined && probedVersion !== expectedVersion) {
    state = 'stale';
    updateNeeded = true;
  } else if (probe.stale) {
    state = 'stale';
    updateNeeded = true;
  } else {
    state = 'ready';
  }
  /** 回滚指针，仅在存在回滚版本时暴露 */
  const rollback = rollbackVersion
    ? { version: rollbackVersion, versionFile: join(installDir, WEBKIT_ROLLBACK_VERSION_FILE) }
    : undefined;
  /** 安装元数据 */
  const metadata: WebkitInstallMetadata = {
    installDir,
    versionFile,
    ...(recordedVersion ? { recordedVersion } : {}),
    ...(expectedVersion ? { expectedVersion } : {}),
    ...(rollback ? { rollback } : {}),
  };
  return {
    state,
    available: probe.available,
    needsInstall,
    updateNeeded,
    installDir,
    metadata,
    ...(probedVersion ? { version: probedVersion } : {}),
    ...(probe.executablePath ? { executablePath: probe.executablePath } : {}),
    ...(probe.failure ? { failure: probe.failure } : {}),
    ...(probe.detail ? { detail: probe.detail } : {}),
  };
}

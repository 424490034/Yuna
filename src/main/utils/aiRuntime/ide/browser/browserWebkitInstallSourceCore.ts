// info WebKit 安装来源核心：解析目标路径、校验路径安全、真实探测来源主机与读取生命周期

import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  probeWebkitHost,
  resolveAbkitHostName,
  resolveAbkitInstallDir,
} from './browserWebkitCore';
import {
  resolveWebkitLifecycle,
  type WebkitLifecycle,
} from './browserWebkitLifecycleCore';
import { statPathOrNull } from './browserWebkitMetadata';
import type {
  WebkitInstallTarget,
  WebkitSourceValidation,
} from './browserWebkitInstallTypes';
import { normalizeWebkitVersion } from './browserWebkitVersionCore';

/** 判断子路径是否位于父路径内部 */
function isPathInside(parent: string, child: string): boolean {
  /** 相对路径 */
  const rel = relative(parent, child);
  if (rel === '') {
    return false;
  }
  /** 首段路径 */
  const first = rel.split(/[\\/]/)[0];
  return first !== '..' && !isAbsolute(rel);
}

/** 解析安装目标目录与主机路径 */
export function resolveWebkitInstallTarget(input: {
  /** 目标安装目录，缺省使用 ABKit 默认目录 */
  installDir?: string;
  /** 用户主目录 */
  homeDir?: string;
  /** 目标平台 */
  platform?: NodeJS.Platform;
} = {}): WebkitInstallTarget {
  /** 目标平台 */
  const platform = input.platform ?? process.platform;
  /** 解析后的安装目录 */
  const installDir = resolve(
    input.installDir ?? resolveAbkitInstallDir({ homeDir: input.homeDir }),
  );
  /** 平台主机文件名 */
  const hostName = resolveAbkitHostName(platform);
  return { installDir, hostPath: join(installDir, hostName), hostName, platform };
}

/** 读取目标安装目录的生命周期状态 */
export async function readWebkitLifecycle(
  target: WebkitInstallTarget,
  versionTimeoutMs?: number,
): Promise<WebkitLifecycle> {
  return resolveWebkitLifecycle({
    probe: {
      configuredPath: target.hostPath,
      env: {},
      platform: target.platform,
      ...(versionTimeoutMs ? { versionTimeoutMs } : {}),
    },
  });
}

/** 校验来源目录、主机可执行性与真实版本 */
export async function validateWebkitSource(input: {
  /** 来源目录 */
  sourceDir: string;
  /** 目标安装目录 */
  installDir: string;
  /** 目标平台 */
  platform: NodeJS.Platform;
  /** 期望来源版本 */
  expectedVersion?: string;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}): Promise<WebkitSourceValidation> {
  /** 来源目录原文 */
  const rawSource = input.sourceDir?.trim() ?? '';
  /** 解析后的来源目录 */
  const sourceDir = rawSource ? resolve(rawSource) : '';
  /** 来源主机路径 */
  const sourceHostPath = sourceDir ? join(sourceDir, resolveAbkitHostName(input.platform)) : '';
  /** 校验基础字段 */
  const base = { sourceDir, sourceHostPath };
  if (!rawSource) {
    return { ok: false, ...base, failure: 'invalid-source-path', detail: '来源目录为空' };
  }
  /** 路径比较键，Windows 忽略大小写 */
  const sourceKey = input.platform === 'win32' ? sourceDir.toLowerCase() : sourceDir;
  /** 安装目录比较键，Windows 忽略大小写 */
  const installKey =
    input.platform === 'win32' ? input.installDir.toLowerCase() : input.installDir;
  if (
    sourceKey === installKey ||
    isPathInside(installKey, sourceKey) ||
    isPathInside(sourceKey, installKey)
  ) {
    return { ok: false, ...base, failure: 'unsafe-source-path', detail: '来源目录与安装目录重叠' };
  }
  /** 来源目录状态 */
  const dirStat = await statPathOrNull(sourceDir);
  if (!dirStat?.isDirectory()) {
    return { ok: false, ...base, failure: 'source-missing', detail: `来源目录不存在: ${sourceDir}` };
  }
  /** 来源主机状态 */
  const hostStat = await statPathOrNull(sourceHostPath);
  if (!hostStat?.isFile()) {
    return {
      ok: false,
      ...base,
      failure: 'source-missing',
      detail: `来源主机不存在: ${sourceHostPath}`,
    };
  }
  /** 来源主机真实探测结果 */
  const probe = await probeWebkitHost({
    configuredPath: sourceHostPath,
    env: {},
    platform: input.platform,
    ...(input.versionTimeoutMs ? { versionTimeoutMs: input.versionTimeoutMs } : {}),
  });
  if (!probe.available || !probe.version) {
    if (probe.failure === 'not-executable') {
      return { ok: false, ...base, failure: 'source-not-executable', detail: probe.detail };
    }
    if (probe.failure === 'missing' || probe.failure === 'not-a-file') {
      return { ok: false, ...base, failure: 'source-missing', detail: probe.detail };
    }
    return {
      ok: false,
      ...base,
      failure: 'source-version-unavailable',
      detail: probe.detail ?? probe.failure ?? '来源主机版本不可用',
    };
  }
  /** 来源真实版本 */
  const version = normalizeWebkitVersion(probe.version);
  if (probe.recordedVersion && normalizeWebkitVersion(probe.recordedVersion) !== version) {
    return {
      ok: false,
      ...base,
      failure: 'version-mismatch',
      detail: `来源版本记录 ${probe.recordedVersion} 与主机版本 ${version} 不一致`,
    };
  }
  if (input.expectedVersion && normalizeWebkitVersion(input.expectedVersion) !== version) {
    return {
      ok: false,
      ...base,
      failure: 'version-mismatch',
      detail: `期望版本 ${input.expectedVersion} 与来源版本 ${version} 不一致`,
    };
  }
  return { ok: true, ...base, version };
}

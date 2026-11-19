import { app } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import type { DownloadPluginManifest } from '../types';

/** 宿主版本读取失败时的兜底版本 */
export const FALLBACK_HOST_VERSION = '0.0.0';

/** 判断是否运行在 Electron 主进程 */
const isElectronRuntime = (): boolean => Boolean(process.versions.electron);

/** 从 package.json 读取版本 */
const readPackageVersion = (): string => {
  const candidates = [
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(__dirname, '../../../../../package.json'),
  ];
  for (const candidate of candidates) {
    try {
      const raw = JSON.parse(readFileSync(candidate, 'utf8')) as unknown;
      if (
        typeof raw === 'object' &&
        raw !== null &&
        typeof (raw as Record<string, unknown>).version === 'string'
      ) {
        const version = (raw as Record<string, string>).version;
        if (semver.valid(version)) {
          return version;
        }
      }
    } catch {
      continue;
    }
  }
  return FALLBACK_HOST_VERSION;
};

/**
 * 读取宿主版本
 * 优先使用 Electron 应用版本；开发/测试环境回退到 package.json 版本。
 * @returns 宿主版本
 */
export const resolveHostVersion = (): string => {
  if (isElectronRuntime()) {
    try {
      const version = app?.getVersion();
      if (version && semver.valid(version)) {
        return version;
      }
    } catch {
      // 应用未就绪时回退到 package.json
    }
  }
  return readPackageVersion();
};

/** 引擎兼容性检查结果 */
export type EngineCompatibilityResult =
  | { compatible: true }
  | { compatible: false; error: string };

/**
 * 检查插件引擎范围与宿主版本是否兼容
 * @param manifest 插件清单
 * @param hostVersion 宿主版本，默认自动解析
 * @returns 兼容性结果
 */
export const checkEngineCompatibility = (
  manifest: Pick<DownloadPluginManifest, 'engines'>,
  hostVersion = resolveHostVersion(),
): EngineCompatibilityResult => {
  const range = manifest.engines?.yuna;
  if (!range) {
    return { compatible: true };
  }
  if (!semver.validRange(range)) {
    return {
      compatible: false,
      error: `插件 engines.yuna 不是合法 semver 范围：${range}`,
    };
  }
  if (!semver.valid(hostVersion)) {
    return {
      compatible: false,
      error: `宿主版本不合法，无法校验插件兼容性：${hostVersion}`,
    };
  }
  if (
    !semver.satisfies(hostVersion, range, {
      includePrerelease: true,
    })
  ) {
    return {
      compatible: false,
      error: `插件不兼容当前宿主版本：要求 yuna ${range}，当前 ${hostVersion}`,
    };
  }
  return { compatible: true };
};

/**
 * 断言插件引擎范围与宿主版本兼容
 * @param manifest 插件清单
 * @param hostVersion 宿主版本
 */
export const assertEngineCompatibility = (
  manifest: Pick<DownloadPluginManifest, 'engines'>,
  hostVersion = resolveHostVersion(),
): void => {
  const result = checkEngineCompatibility(manifest, hostVersion);
  if (!result.compatible) {
    throw new Error(result.error);
  }
};

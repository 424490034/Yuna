import fs from 'node:fs';
import {
  NATIVE_HOST_NAME,
  NATIVE_HOST_PROTOCOL_VERSION,
} from '../constants';
import { NATIVE_HOST_BROWSERS } from './constants';
import {
  isExpectedManifest,
  normalizeNativeHostIds,
  readManifestExtensionIds,
} from './manifest';
import {
  resolveInstalledNativeHostScriptPath,
  resolveNativeHostInstallDirectory,
  resolveNativeHostLauncherPath,
  resolveNativeHostManifestPath,
  type NativeHostPathOptions,
} from './paths';
import { readNativeHostRegistryPath } from './registry';
import type {
  NativeHostBrowser,
  NativeHostBrowserStatus,
  NativeHostManifest,
  NativeHostStatus,
} from './types';

/** 判断文件是否存在 */
const fileExists = (target: string): boolean => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};

/**
 * 读取清单中的扩展标识
 * @param browser 浏览器类型
 * @param manifestPath 清单路径
 * @returns 扩展标识
 */
const readManifestIds = (
  browser: NativeHostBrowser,
  manifestPath: string,
): string[] => {
  if (!fileExists(manifestPath)) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return [];
    }
    const manifest = parsed as NativeHostManifest;
    return isExpectedManifest(manifest)
      ? readManifestExtensionIds(browser, manifest)
      : [];
  } catch {
    return [];
  }
};

/**
 * 读取原生主机状态
 * @param options 路径参数
 * @returns 状态
 */
export const getNativeHostStatus = async (
  options: NativeHostPathOptions = {},
): Promise<NativeHostStatus> => {
  const platform = process.platform;
  const installDirectory = resolveNativeHostInstallDirectory(options);
  const launcherPath = resolveNativeHostLauncherPath(options);
  const scriptPath = resolveInstalledNativeHostScriptPath(options);
  const browsers: NativeHostBrowserStatus[] = [];
  const extensionIds = normalizeNativeHostIds(undefined);
  for (const browser of NATIVE_HOST_BROWSERS) {
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    const registeredPath =
      platform === 'win32'
        ? await readNativeHostRegistryPath(browser)
        : null;
    const ids = readManifestIds(browser, manifestPath);
    extensionIds[browser] = ids;
    browsers.push({
      browser,
      registered: registeredPath !== null,
      registeredPath,
      manifestPath,
      manifestExists: fileExists(manifestPath),
      extensionIds: ids,
    });
  }
  return {
    supported: platform === 'win32',
    platform,
    hostName: NATIVE_HOST_NAME,
    protocolVersion: NATIVE_HOST_PROTOCOL_VERSION,
    installDirectory,
    launcherPath,
    scriptPath,
    scriptExists: fileExists(scriptPath),
    browsers,
    extensionIds,
  };
};

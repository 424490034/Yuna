import fs from 'node:fs';
import { NATIVE_HOST_NAME, NATIVE_HOST_PROTOCOL_VERSION } from '../constants';
import {
  NATIVE_HOST_BROWSERS,
  NATIVE_HOST_WINDOWS_CMD_WARNING,
} from './constants';
import {
  isExpectedManifest,
  normalizeNativeHostIds,
  readManifestExtensionIds,
} from './manifest';
import { readPackagedExtensionIdentity } from './identity';
import {
  hasExecutableBits,
  isNativeHostPlatformSupported,
  resolveInstalledNativeHostScriptPath,
  resolveNativeHostInstallDirectory,
  resolveNativeHostLauncherKind,
  resolveNativeHostLauncherPath,
  resolveNativeHostManifestPath,
  resolveNativeHostNodeRuntime,
  resolveNativeHostPlatform,
  type NativeHostPathOptions,
} from './paths';
import {
  APPIMAGE_LAUNCHER_DRIFT_WARNING,
  detectAppImageLauncherDrift,
  detectAppImageRuntime,
  readLauncherText,
} from '../../appImage';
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
 * 判断启动器是否可被浏览器接受
 * @param target 启动器路径
 * @param kind 启动器类型
 * @param mode 权限位读取函数
 * @returns 是否可执行
 */
const isLauncherExecutable = (
  target: string,
  kind: ReturnType<typeof resolveNativeHostLauncherKind>,
  mode?: (target: string) => number | null,
): boolean => {
  if (!fileExists(target)) {
    return false;
  }
  if (kind === 'cmd') {
    return false;
  }
  if (kind === 'exe') {
    return true;
  }
  try {
    const bits = mode ? mode(target) : fs.statSync(target).mode;
    return bits !== null && hasExecutableBits(bits);
  } catch {
    return false;
  }
};

/**
 * 读取清单中的扩展标识
 * @param browser 目标浏览器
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
  const platform = resolveNativeHostPlatform(options);
  const supported = isNativeHostPlatformSupported(platform);
  const installDirectory = resolveNativeHostInstallDirectory(options);
  const launcherKind = resolveNativeHostLauncherKind(options);
  const launcherPath = resolveNativeHostLauncherPath(options);
  const launcherExecutable = isLauncherExecutable(
    launcherPath,
    launcherKind,
    options.permissions?.mode,
  );
  const readRegistry = options.registry?.read ?? readNativeHostRegistryPath;
  const scriptPath = resolveInstalledNativeHostScriptPath(options);
  const browsers: NativeHostBrowserStatus[] = [];
  const extensionIds = normalizeNativeHostIds(undefined);
  for (const browser of NATIVE_HOST_BROWSERS) {
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    const manifestExists = fileExists(manifestPath);
    const registeredPath =
      platform === 'win32'
        ? await readRegistry(browser)
        : manifestExists
          ? manifestPath
          : null;
    const ids = readManifestIds(browser, manifestPath);
    extensionIds[browser] = ids;
    browsers.push({
      browser,
      registered: registeredPath !== null,
      registeredPath,
      manifestPath,
      manifestExists,
      extensionIds: ids,
    });
  }
  const appImage = detectAppImageRuntime({
    platform,
    env: options.env ?? process.env,
  });
  const launcherDrift = detectAppImageLauncherDrift({
    isAppImage: appImage.isAppImage,
    launcherPath,
    launcherExists: fileExists(launcherPath),
    currentRuntimePath: resolveNativeHostNodeRuntime(options).nodePath,
    readLauncher: (target) =>
      readLauncherText(target, (filePath) => fs.readFileSync(filePath, 'utf8')),
  });
  const warnings: string[] = [];
  if (!supported) {
    warnings.push('当前平台不支持原生消息主机');
  }
  if (platform === 'win32' && launcherKind === 'cmd') {
    warnings.push(NATIVE_HOST_WINDOWS_CMD_WARNING);
  }
  if (
    launcherKind === 'sh' &&
    fileExists(launcherPath) &&
    !launcherExecutable
  ) {
    warnings.push('原生消息主机启动器缺少执行权限');
  }
  if (launcherDrift.drifted) {
    warnings.push(APPIMAGE_LAUNCHER_DRIFT_WARNING);
  }
  return {
    supported,
    platform,
    hostName: NATIVE_HOST_NAME,
    protocolVersion: NATIVE_HOST_PROTOCOL_VERSION,
    installDirectory,
    launcherPath,
    launcherKind,
    launcherExecutable,
    appImageRuntime: appImage.isAppImage,
    appImagePath: appImage.appImagePath,
    launcherDrifted: launcherDrift.drifted,
    launcherRuntimePath: launcherDrift.launcherRuntimePath,
    scriptPath,
    scriptExists: fileExists(scriptPath),
    browsers,
    extensionIds,
    fixedExtensionIds:
      options.extensionIdentity === undefined
        ? readPackagedExtensionIdentity(options)
        : options.extensionIdentity,
    warnings,
  };
};

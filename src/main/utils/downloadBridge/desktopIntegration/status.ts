import { detectAppImageRuntime } from '../../appImage';
import { getNativeHostStatus } from '../nativeHost';
import {
  DESKTOP_APPIMAGE_PATH_WARNING,
  DESKTOP_ICON_MISSING_WARNING,
  DESKTOP_LINUX_PACKAGE_WARNING,
  DESKTOP_UNSUPPORTED_WARNING,
} from './constants';
import { hasDesktopProtocolHandler, isManagedDesktopEntry } from './desktopEntry';
import { createDesktopIntegrationIo } from './io';
import {
  resolveDesktopExecPath,
  resolveDesktopIntegrationPaths,
  resolveDesktopIconSourcePath,
} from './paths';
import { isManagedFile, readDesktopIntegrationState } from './state';
import type {
  DesktopIntegrationOptions,
  DesktopIntegrationRuntimeKind,
  DesktopIntegrationStatus,
} from './types';

/**
 * 解析桌面集成运行形态
 * @param platform 目标平台
 * @param isAppImage 是否 AppImage
 * @returns 运行形态
 */
const resolveRuntimeKind = (
  platform: NodeJS.Platform,
  isAppImage: boolean,
): DesktopIntegrationRuntimeKind => {
  if (platform !== 'linux') {
    return 'unsupported';
  }
  return isAppImage ? 'appimage' : 'linux-package';
};

/**
 * 读取桌面集成状态
 * @param options 路径参数
 * @returns 桌面集成状态
 */
export const getDesktopIntegrationStatus = async (
  options: DesktopIntegrationOptions = {},
): Promise<DesktopIntegrationStatus> => {
  const platform = options.platform ?? process.platform;
  const runtime = detectAppImageRuntime({
    platform,
    env: options.env ?? process.env,
    execPath: options.execPath,
  });
  const supported = platform === 'linux';
  const runtimeKind = resolveRuntimeKind(platform, runtime.isAppImage);
  const paths = resolveDesktopIntegrationPaths(options);
  const io = createDesktopIntegrationIo(options.io);
  const state = await readDesktopIntegrationState(io, paths.statePath);
  const desktopEntryExists = io.exists(paths.desktopEntryPath);
  let desktopContent: string | null = null;
  if (desktopEntryExists) {
    try {
      desktopContent = (await io.readFile(paths.desktopEntryPath)).toString(
        'utf8',
      );
    } catch {
      desktopContent = null;
    }
  }
  const desktopManaged =
    isManagedFile(state, paths.desktopEntryPath) ||
    isManagedDesktopEntry(desktopContent);
  const desktopEntryInstalled = desktopEntryExists && desktopManaged;
  const iconInstalled =
    io.exists(paths.iconPath) && isManagedFile(state, paths.iconPath);
  const protocolHandlerInstalled =
    desktopEntryInstalled && hasDesktopProtocolHandler(desktopContent);
  const execPath = resolveDesktopExecPath(options, runtime.appImagePath);
  const warnings: string[] = [];
  if (!supported) {
    warnings.push(DESKTOP_UNSUPPORTED_WARNING);
  } else if (!runtime.isAppImage) {
    warnings.push(DESKTOP_LINUX_PACKAGE_WARNING);
  }
  if (supported && !execPath) {
    warnings.push(DESKTOP_APPIMAGE_PATH_WARNING);
  }
  let nativeHostBrowsers: DesktopIntegrationStatus['nativeHostBrowsers'] = [];
  if (supported) {
    try {
      const status = await (options.getNativeHostStatus ?? getNativeHostStatus)(
        options,
      );
      nativeHostBrowsers = status.browsers
        .filter((item) => item.registered)
        .map((item) => item.browser);
    } catch {
      // info 原生主机不可用时仅展示桌面入口状态
    }
  }
  if (supported && !resolveDesktopIconSourcePath(options)) {
    warnings.push(DESKTOP_ICON_MISSING_WARNING);
  }
  return {
    supported,
    platform,
    runtimeKind,
    appImagePath: runtime.appImagePath,
    execPath,
    dataHome: paths.dataHome,
    desktopEntryPath: paths.desktopEntryPath,
    iconPath: paths.iconPath,
    desktopEntryInstalled,
    iconInstalled,
    protocolHandlerInstalled,
    nativeHostInstalled: nativeHostBrowsers.length > 0,
    nativeHostBrowsers,
    warnings,
  };
};

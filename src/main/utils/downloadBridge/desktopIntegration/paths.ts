import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NativeHostPathOptions } from '../nativeHost';
import {
  DESKTOP_ENTRY_FILENAME,
  DESKTOP_ICON_FILENAME,
  DESKTOP_STATE_DIRECTORY,
  DESKTOP_STATE_FILENAME,
} from './constants';
import type { DesktopIntegrationPaths } from './types';

/**
 * 按目标平台选择路径实现
 * @param platform 目标平台
 * @returns 路径实现
 */
const pathFor = (platform: NodeJS.Platform): path.PlatformPath =>
  platform === 'win32' ? path.win32 : path.posix;

/**
 * 判断文本是否包含控制字符
 * @param value 待检测文本
 * @returns 是否包含控制字符
 */
export const hasDesktopControlCharacters = (value: string): boolean =>
  [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

/**
 * 校验用户目录绝对路径
 * @param target 路径
 * @param label 字段名
 * @param platform 目标平台
 */
export const assertDesktopSafePath = (
  target: string,
  label: string,
  platform: NodeJS.Platform,
): void => {
  const targetPath = pathFor(platform);
  if (
    !target ||
    target.includes('\0') ||
    hasDesktopControlCharacters(target) ||
    !targetPath.isAbsolute(target) ||
    target.replace(/\\/g, '/').split('/').includes('..')
  ) {
    throw new Error(`${label} 必须是安全的绝对路径`);
  }
};

/**
 * 判断目标路径是否位于根目录内
 * @param root 根目录
 * @param target 目标路径
 * @param platform 目标平台
 * @returns 是否在根目录内
 */
export const isDesktopPathInside = (
  root: string,
  target: string,
  platform: NodeJS.Platform,
): boolean => {
  const targetPath = pathFor(platform);
  const relative = targetPath.relative(
    targetPath.resolve(root),
    targetPath.resolve(target),
  );
  return relative === '' || (!relative.startsWith('..') && !targetPath.isAbsolute(relative));
};

/**
 * 读取用户主目录
 * @param options 路径参数
 * @returns 用户主目录
 */
export const resolveDesktopHomeDirectory = (
  options: NativeHostPathOptions = {},
): string => {
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? os.homedir();
  assertDesktopSafePath(home, '用户主目录', platform);
  return home;
};

/**
 * 读取用户数据目录
 * XDG_DATA_HOME 必须位于用户主目录内，否则回退默认目录
 * @param options 路径参数
 * @returns 用户数据目录
 */
export const resolveDesktopDataHome = (
  options: NativeHostPathOptions = {},
): string => {
  const platform = options.platform ?? process.platform;
  const home = resolveDesktopHomeDirectory(options);
  const targetPath = pathFor(platform);
  const xdg = (options.env ?? process.env).XDG_DATA_HOME?.trim();
  if (xdg) {
    try {
      assertDesktopSafePath(xdg, 'XDG_DATA_HOME', platform);
      if (isDesktopPathInside(home, xdg, platform)) {
        return xdg;
      }
    } catch {
      // info 非法数据目录忽略，回退用户默认目录
    }
  }
  return targetPath.join(
    targetPath.resolve(home),
    platform === 'win32' ? 'AppData/Local' : '.local/share',
  );
};

/**
 * 解析桌面集成文件路径
 * @param options 路径参数
 * @returns 路径集合
 */
export const resolveDesktopIntegrationPaths = (
  options: NativeHostPathOptions = {},
): DesktopIntegrationPaths => {
  const platform = options.platform ?? process.platform;
  const targetPath = pathFor(platform);
  const dataHome = resolveDesktopDataHome(options);
  const desktopEntryPath = targetPath.join(
    dataHome,
    'applications',
    DESKTOP_ENTRY_FILENAME,
  );
  const iconPath = targetPath.join(
    dataHome,
    'icons',
    'hicolor',
    '256x256',
    'apps',
    DESKTOP_ICON_FILENAME,
  );
  const statePath = targetPath.join(
    dataHome,
    DESKTOP_STATE_DIRECTORY,
    DESKTOP_STATE_FILENAME,
  );
  return { dataHome, desktopEntryPath, iconPath, statePath };
};

/**
 * 解析要写入桌面入口的可执行路径
 * @param options 路径参数
 * @param appImagePath AppImage 路径
 * @returns 可执行路径
 */
export const resolveDesktopExecPath = (
  options: NativeHostPathOptions = {},
  appImagePath: string | null,
): string | null => {
  const platform = options.platform ?? process.platform;
  const targetPath = pathFor(platform);
  const candidate = appImagePath ?? options.execPath ?? process.execPath;
  if (
    !candidate ||
    candidate.includes('\0') ||
    hasDesktopControlCharacters(candidate) ||
    !targetPath.isAbsolute(candidate)
  ) {
    return null;
  }
  return candidate;
};

/**
 * 解析内置图标源文件
 * @param options 路径参数
 * @returns 图标路径
 */
export const resolveDesktopIconSourcePath = (
  options: NativeHostPathOptions & { iconSourcePath?: string } = {},
): string | null => {
  const resources =
    options.resourcesPath ??
    (typeof process.resourcesPath === 'string' && process.resourcesPath
      ? process.resourcesPath
      : null);
  const candidates = [
    options.iconSourcePath,
    resources ? path.join(resources, 'assets', 'icon.png') : null,
    path.join(options.repoRoot ?? process.cwd(), 'assets', 'icon.png'),
  ].filter((item): item is string => Boolean(item));
  return candidates.find((item) => fs.existsSync(item)) ?? null;
};

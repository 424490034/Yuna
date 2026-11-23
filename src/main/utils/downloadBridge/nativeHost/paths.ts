import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { BRIDGE_DIRECTORY_NAME, DOWNLOAD_BRIDGE_PORTS } from '../constants';
import {
  NATIVE_HOST_CONFIG_FILENAME,
  NATIVE_HOST_DARWIN_MANIFEST_DIRECTORIES,
  NATIVE_HOST_EXE_LAUNCHER_FILENAME,
  NATIVE_HOST_INSTALL_DIR,
  NATIVE_HOST_LAUNCHER_CONFIG_FILENAME,
  NATIVE_HOST_LAUNCHER_FILENAME,
  NATIVE_HOST_LAUNCHER_FILENAMES,
  NATIVE_HOST_LINUX_CONFIG_SEGMENT,
  NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES,
  NATIVE_HOST_MANIFEST_FILENAMES,
  NATIVE_HOST_SCRIPT_FILENAME,
  NATIVE_HOST_SHELL_LAUNCHER_FILENAME,
  NATIVE_HOST_TEMPLATE_FILENAMES,
} from './constants';
import type {
  NativeHostBrowser,
  NativeHostExtensionIdentity,
  NativeHostLauncherKind,
  NativeHostPermissionAdapter,
  NativeHostRegistryAdapter,
} from './types';

/** 路径解析参数 */
export interface NativeHostPathOptions {
  /** 目标平台（默认当前平台） */
  platform?: NodeJS.Platform;
  /** 是否打包环境 */
  isPackaged?: boolean;
  /** 资源目录 */
  resourcesPath?: string;
  /** 仓库根目录 */
  repoRoot?: string;
  /** 应用数据目录 */
  userDataDir?: string;
  /** 用户主目录 */
  homeDir?: string;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 可执行文件路径 */
  execPath?: string;
  /** 处理器架构 */
  arch?: string;
  /** 路径存在检查 */
  exists?: (target: string) => boolean;
  /** 注册表适配器（默认使用系统注册表） */
  registry?: NativeHostRegistryAdapter;
  /** 启动器权限适配器（默认使用文件系统） */
  permissions?: NativeHostPermissionAdapter;
  /** 打包固定扩展标识；undefined 时读取打包元数据，null 时跳过校验 */
  extensionIdentity?: NativeHostExtensionIdentity | null;
}

/** 原生主机 Node 运行环境 */
export interface NativeHostNodeRuntime {
  /** Node 可执行文件路径 */
  nodePath: string;
  /** 是否通过 Electron 以 Node 模式运行 */
  useElectronRunAsNode: boolean;
}

/** 默认路径存在检查 */
const defaultExists = (target: string): boolean => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};

/** 支持的原生主机平台 */
const SUPPORTED_PLATFORMS = new Set<NodeJS.Platform>([
  'win32',
  'darwin',
  'linux',
]);

/**
 * 判断平台是否受支持
 * @param platform 平台
 * @returns 是否受支持
 */
export const isNativeHostPlatformSupported = (
  platform: NodeJS.Platform,
): boolean => SUPPORTED_PLATFORMS.has(platform);

/**
 * 读取目标平台
 * @param options 路径参数
 * @returns 目标平台
 */
export const resolveNativeHostPlatform = (
  options: NativeHostPathOptions = {},
): NodeJS.Platform => options.platform ?? process.platform;

/**
 * 读取用户主目录
 * @param options 路径参数
 * @returns 用户主目录
 */
export const resolveNativeHostHomeDirectory = (
  options: NativeHostPathOptions = {},
): string => options.homeDir ?? os.homedir();

/**
 * 读取环境变量
 * @param options 路径参数
 * @returns 环境变量
 */
const resolveEnv = (options: NativeHostPathOptions): NodeJS.ProcessEnv =>
  options.env ?? process.env;

/**
 * 读取资源目录
 * @param options 路径参数
 * @returns 资源目录
 */
const resolveResourcesPath = (options: NativeHostPathOptions): string => {
  if (options.resourcesPath) {
    return options.resourcesPath;
  }
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    return process.resourcesPath;
  }
  return path.join(options.repoRoot ?? process.cwd(), 'resources');
};

/**
 * 判断是否打包环境
 * @param options 路径参数
 * @returns 是否打包环境
 */
const resolvePackaged = (options: NativeHostPathOptions): boolean =>
  options.isPackaged ??
  (typeof app.isPackaged === 'boolean' ? app.isPackaged : false);

/**
 * 判断路径是否为目标平台的绝对路径
 * @param target 路径
 * @param platform 目标平台
 * @returns 是否绝对路径
 */
export const isNativeHostAbsolutePath = (
  target: string,
  platform: NodeJS.Platform,
): boolean => {
  if (!target || target.includes('\0')) {
    return false;
  }
  return platform === 'win32'
    ? path.win32.isAbsolute(target)
    : target.startsWith('/');
};

/**
 * 校验目标平台绝对路径，拒绝空路径、空字符与父目录跳转
 * @param target 路径
 * @param label 字段名
 * @param platform 目标平台
 */
export const assertNativeHostSafePath = (
  target: string,
  label: string,
  platform: NodeJS.Platform,
): void => {
  if (!isNativeHostAbsolutePath(target, platform)) {
    throw new Error(`${label} 必须是绝对路径`);
  }
  const normalized = target.replace(/\\/g, '/');
  if (normalized.split('/').includes('..')) {
    throw new Error(`${label} 不允许包含父目录跳转`);
  }
};

/**
 * 解析原生主机资源目录
 * @param options 路径参数
 * @returns 资源目录
 */
export const resolveNativeHostResourceDirectory = (
  options: NativeHostPathOptions = {},
): string => {
  const packaged = resolvePackaged(options);
  return packaged
    ? path.join(resolveResourcesPath(options), NATIVE_HOST_INSTALL_DIR)
    : path.join(
        options.repoRoot ?? process.cwd(),
        'resources',
        NATIVE_HOST_INSTALL_DIR,
      );
};

/**
 * 解析原生主机安装目录
 * @param options 路径参数
 * @returns 安装目录
 */
export const resolveNativeHostInstallDirectory = (
  options: NativeHostPathOptions = {},
): string => {
  const userDataDir = options.userDataDir ?? app.getPath('userData');
  if (!path.isAbsolute(userDataDir)) {
    throw new Error('用户数据目录必须是绝对路径');
  }
  return path.join(userDataDir, BRIDGE_DIRECTORY_NAME, NATIVE_HOST_INSTALL_DIR);
};

/**
 * 解析 Linux 配置目录
 * @param options 路径参数
 * @returns 配置目录
 */
const resolveLinuxConfigDirectory = (options: NativeHostPathOptions): string => {
  const platform = resolveNativeHostPlatform(options);
  const home = resolveNativeHostHomeDirectory(options);
  const xdg = resolveEnv(options).XDG_CONFIG_HOME;
  if (xdg && isNativeHostAbsolutePath(xdg, platform)) {
    try {
      assertNativeHostSafePath(xdg, 'XDG_CONFIG_HOME', platform);
      return xdg;
    } catch {
      // info 非法配置目录忽略，回退到用户主目录
    }
  }
  return path.posix.join(home, NATIVE_HOST_LINUX_CONFIG_SEGMENT);
};

/**
 * 解析浏览器清单目录
 * @param browser 浏览器类型
 * @param options 路径参数
 * @returns 清单目录
 */
export const resolveNativeHostManifestDirectory = (
  browser: NativeHostBrowser,
  options: NativeHostPathOptions = {},
): string => {
  const platform = resolveNativeHostPlatform(options);
  if (platform === 'win32') {
    return resolveNativeHostInstallDirectory(options);
  }
  if (platform === 'darwin') {
    const home = resolveNativeHostHomeDirectory(options);
    assertNativeHostSafePath(home, '用户主目录', platform);
    return path.posix.join(
      home,
      NATIVE_HOST_DARWIN_MANIFEST_DIRECTORIES[browser],
    );
  }
  if (platform === 'linux') {
    const config = NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES[browser];
    const root =
      config.root === 'config'
        ? resolveLinuxConfigDirectory(options)
        : resolveNativeHostHomeDirectory(options);
    assertNativeHostSafePath(root, '清单根目录', platform);
    return path.posix.join(root, config.segments);
  }
  return resolveNativeHostInstallDirectory(options);
};

/**
 * 解析原生主机入口脚本
 * @param options 路径参数
 * @returns 脚本路径
 */
export const resolveNativeHostScriptPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(resolveNativeHostResourceDirectory(options), NATIVE_HOST_SCRIPT_FILENAME);

/**
 * 解析已安装的原生主机脚本路径
 * @param options 路径参数
 * @returns 脚本路径
 */
export const resolveInstalledNativeHostScriptPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(resolveNativeHostInstallDirectory(options), NATIVE_HOST_SCRIPT_FILENAME);

/**
 * 解析原生主机启动器类型
 * @param options 路径参数
 * @returns 启动器类型
 */
export const resolveNativeHostLauncherKind = (
  options: NativeHostPathOptions = {},
): NativeHostLauncherKind => {
  const platform = resolveNativeHostPlatform(options);
  if (platform !== 'win32') {
    return 'sh';
  }
  const exists = options.exists ?? defaultExists;
  return exists(resolveNativeHostExeLauncherPath(options)) ? 'exe' : 'cmd';
};

/**
 * 解析已安装的 Windows 可执行启动器路径
 * @param options 路径参数
 * @returns 启动器路径
 */
export const resolveNativeHostExeLauncherPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostInstallDirectory(options),
    NATIVE_HOST_EXE_LAUNCHER_FILENAME,
  );

/**
 * 解析原生主机启动器路径
 * @param options 路径参数
 * @returns 启动器路径
 */
export const resolveNativeHostLauncherPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostInstallDirectory(options),
    NATIVE_HOST_LAUNCHER_FILENAMES[resolveNativeHostLauncherKind(options)],
  );

/**
 * 解析原生主机启动器配置文件路径
 * @param options 路径参数
 * @returns 配置文件路径
 */
export const resolveNativeHostLauncherConfigPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostInstallDirectory(options),
    NATIVE_HOST_LAUNCHER_CONFIG_FILENAME,
  );

/**
 * 解析原生主机配置路径
 * @param options 路径参数
 * @returns 配置路径
 */
export const resolveNativeHostConfigPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostInstallDirectory(options),
    NATIVE_HOST_CONFIG_FILENAME,
  );

/**
 * 解析浏览器清单路径
 * @param browser 浏览器类型
 * @param options 路径参数
 * @returns 清单路径
 */
export const resolveNativeHostManifestPath = (
  browser: NativeHostBrowser,
  options: NativeHostPathOptions = {},
): string => {
  const platform = resolveNativeHostPlatform(options);
  const directory = resolveNativeHostManifestDirectory(browser, options);
  const filename = NATIVE_HOST_MANIFEST_FILENAMES[browser];
  return platform === 'win32'
    ? path.join(directory, filename)
    : path.posix.join(directory, filename);
};

/**
 * 解析浏览器清单模板路径
 * @param browser 浏览器类型
 * @param options 路径参数
 * @returns 模板路径
 */
export const resolveNativeHostTemplatePath = (
  browser: NativeHostBrowser,
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostResourceDirectory(options),
    'manifests',
    NATIVE_HOST_TEMPLATE_FILENAMES[browser],
  );

/**
 * 解析原生主机 Node 运行环境
 * @param options 路径参数
 * @returns 运行环境
 */
export const resolveNativeHostNodeRuntime = (
  options: NativeHostPathOptions = {},
): NativeHostNodeRuntime => {
  const exists = options.exists ?? defaultExists;
  const platform = resolveNativeHostPlatform(options);
  const resourcesPath = resolveResourcesPath(options);
  const arch = options.arch ?? process.arch;
  const nodeName = platform === 'win32' ? 'node.exe' : 'node';
  const bundledNode = path.join(resourcesPath, 'bin', nodeName);
  if (exists(bundledNode)) {
    return { nodePath: bundledNode, useElectronRunAsNode: false };
  }
  const devNode = path.join(
    options.repoRoot ?? process.cwd(),
    'resources',
    'bin',
    `${platform}-${arch}`,
    nodeName,
  );
  if (exists(devNode)) {
    return { nodePath: devNode, useElectronRunAsNode: false };
  }
  return {
    nodePath: options.execPath ?? process.execPath,
    useElectronRunAsNode: true,
  };
};

/**
 * 列出内置 Windows 可执行启动器候选路径
 * @param options 路径参数
 * @returns 候选路径
 */
export const resolveBundledNativeHostLauncherCandidates = (
  options: NativeHostPathOptions = {},
): string[] => {
  const platform = resolveNativeHostPlatform(options);
  if (platform !== 'win32') {
    return [];
  }
  const arch = options.arch ?? process.arch;
  const resources = resolveNativeHostResourceDirectory(options);
  return [
    path.join(resources, 'bin', `win32-${arch}`, NATIVE_HOST_EXE_LAUNCHER_FILENAME),
    path.join(resources, NATIVE_HOST_EXE_LAUNCHER_FILENAME),
  ];
};

/**
 * 转义 Windows 批处理双引号路径
 * @param value 原始路径
 * @returns 转义后的路径
 */
const escapeWindowsBatchPath = (value: string): string =>
  value.replace(/%/g, '%%').replace(/"/g, '""');

/**
 * 生成 Windows 启动器脚本
 * @param runtime Node 运行环境
 * @param scriptPath 主机脚本路径
 * @returns 脚本内容
 */
export const buildNativeHostLauncher = (
  runtime: NativeHostNodeRuntime,
  scriptPath: string,
): string => {
  const nodePath = escapeWindowsBatchPath(runtime.nodePath);
  const hostPath = escapeWindowsBatchPath(scriptPath);
  const lines = ['@echo off', 'setlocal'];
  if (runtime.useElectronRunAsNode) {
    lines.push('set "ELECTRON_RUN_AS_NODE=1"');
  }
  lines.push(`"${nodePath}" "${hostPath}" %*`);
  lines.push('exit /b %errorlevel%');
  return `${lines.join('\r\n')}\r\n`;
};

/**
 * 转义 POSIX shell 双引号字符串
 * @param value 原始值
 * @returns 转义后的值
 */
const escapeShellDoubleQuoted = (value: string): string =>
  value.replace(/(["\\$`])/g, '\\$1');

/**
 * 生成 POSIX 启动器脚本
 * @param runtime Node 运行环境
 * @param scriptPath 主机脚本路径
 * @returns 脚本内容
 */
export const buildNativeHostShellLauncher = (
  runtime: NativeHostNodeRuntime,
  scriptPath: string,
): string => {
  const nodePath = escapeShellDoubleQuoted(runtime.nodePath);
  const hostPath = escapeShellDoubleQuoted(scriptPath);
  const lines = ['#!/bin/sh', 'set -eu'];
  if (runtime.useElectronRunAsNode) {
    lines.push('ELECTRON_RUN_AS_NODE=1');
    lines.push('export ELECTRON_RUN_AS_NODE');
  }
  lines.push(`exec "${nodePath}" "${hostPath}" "$@"`);
  return `${lines.join('\n')}\n`;
};

/**
 * 判断权限位是否包含执行权限
 * @param mode 权限位
 * @returns 是否可执行
 */
export const hasExecutableBits = (mode: number): boolean =>
  (mode & 0o111) !== 0;

/**
 * 生成 Windows 可执行启动器配置
 * @param runtime Node 运行环境
 * @returns 配置内容
 */
export const buildNativeHostLauncherConfig = (
  runtime: NativeHostNodeRuntime,
): string =>
  [
    `node=${runtime.nodePath}`,
    `runAsNode=${runtime.useElectronRunAsNode ? 1 : 0}`,
    '',
  ].join('\n');

/** 允许连接的本机桥端口 */
export const NATIVE_HOST_BRIDGE_PORTS = [...DOWNLOAD_BRIDGE_PORTS];

/** 启动器相关文件名 */
export {
  NATIVE_HOST_EXE_LAUNCHER_FILENAME,
  NATIVE_HOST_LAUNCHER_FILENAME,
  NATIVE_HOST_SHELL_LAUNCHER_FILENAME,
};

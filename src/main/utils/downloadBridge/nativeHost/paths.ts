import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { BRIDGE_DIRECTORY_NAME, DOWNLOAD_BRIDGE_PORTS } from '../constants';
import {
  NATIVE_HOST_CONFIG_FILENAME,
  NATIVE_HOST_INSTALL_DIR,
  NATIVE_HOST_LAUNCHER_FILENAME,
  NATIVE_HOST_MANIFEST_FILENAMES,
  NATIVE_HOST_SCRIPT_FILENAME,
  NATIVE_HOST_TEMPLATE_FILENAMES,
} from './constants';
import type { NativeHostBrowser } from './types';

/** 路径解析参数 */
export interface NativeHostPathOptions {
  /** 是否打包环境 */
  isPackaged?: boolean;
  /** 资源目录 */
  resourcesPath?: string;
  /** 仓库根目录 */
  repoRoot?: string;
  /** 应用数据目录 */
  userDataDir?: string;
  /** 可执行文件路径 */
  execPath?: string;
  /** 处理器架构 */
  arch?: string;
  /** 路径存在检查 */
  exists?: (target: string) => boolean;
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

/** 读取资源目录 */
const resolveResourcesPath = (options: NativeHostPathOptions): string => {
  if (options.resourcesPath) {
    return options.resourcesPath;
  }
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    return process.resourcesPath;
  }
  return path.join(options.repoRoot ?? process.cwd(), 'resources');
};

/** 判断是否打包环境 */
const resolvePackaged = (options: NativeHostPathOptions): boolean =>
  options.isPackaged ??
  (typeof app.isPackaged === 'boolean' ? app.isPackaged : false);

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
    : path.join(options.repoRoot ?? process.cwd(), 'resources', NATIVE_HOST_INSTALL_DIR);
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
  return path.join(userDataDir, BRIDGE_DIRECTORY_NAME, NATIVE_HOST_INSTALL_DIR);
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
 * 解析原生主机启动器路径
 * @param options 路径参数
 * @returns 启动器路径
 */
export const resolveNativeHostLauncherPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(resolveNativeHostInstallDirectory(options), NATIVE_HOST_LAUNCHER_FILENAME);

/**
 * 解析原生主机配置路径
 * @param options 路径参数
 * @returns 配置路径
 */
export const resolveNativeHostConfigPath = (
  options: NativeHostPathOptions = {},
): string =>
  path.join(resolveNativeHostInstallDirectory(options), NATIVE_HOST_CONFIG_FILENAME);

/**
 * 解析浏览器清单路径
 * @param browser 浏览器类型
 * @param options 路径参数
 * @returns 清单路径
 */
export const resolveNativeHostManifestPath = (
  browser: NativeHostBrowser,
  options: NativeHostPathOptions = {},
): string =>
  path.join(
    resolveNativeHostInstallDirectory(options),
    NATIVE_HOST_MANIFEST_FILENAMES[browser],
  );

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
  const resourcesPath = resolveResourcesPath(options);
  const arch = options.arch ?? process.arch;
  const bundledNode = path.join(
    resourcesPath,
    'bin',
    process.platform === 'win32' ? 'node.exe' : 'node',
  );
  if (exists(bundledNode)) {
    return { nodePath: bundledNode, useElectronRunAsNode: false };
  }
  const devNode = path.join(
    options.repoRoot ?? process.cwd(),
    'resources',
    'bin',
    `win32-${arch}`,
    'node.exe',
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
 * 生成 Windows 启动器脚本
 * @param runtime Node 运行环境
 * @param scriptPath 主机脚本路径
 * @returns 脚本内容
 */
export const buildNativeHostLauncher = (
  runtime: NativeHostNodeRuntime,
  scriptPath: string,
): string => {
  const nodePath = runtime.nodePath.replace(/%/g, '%%');
  const hostPath = scriptPath.replace(/%/g, '%%');
  const lines = ['@echo off', 'setlocal'];
  if (runtime.useElectronRunAsNode) {
    lines.push('set "ELECTRON_RUN_AS_NODE=1"');
  }
  lines.push(`"${nodePath}" "${hostPath}" %*`);
  lines.push('exit /b %errorlevel%');
  return `${lines.join('\r\n')}\r\n`;
};

/** 允许连接的本机桥端口 */
export const NATIVE_HOST_BRIDGE_PORTS = [...DOWNLOAD_BRIDGE_PORTS];

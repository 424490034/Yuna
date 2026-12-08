import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { BROWSER_RELAY_EXTENSION_DIR_NAME } from '../../../shared/ide/browserRelay';
import { resolveDownloadCliEndpointPath } from './cliEndpoint';

/** CLI 运行状态 */
export interface DownloadCliStatus {
  /** 内置 CLI 是否可用 */
  available: boolean;
  /** CLI 版本号 */
  version: string | null;
  /** CLI 入口脚本绝对路径 */
  scriptPath: string | null;
  /** 推荐调用命令（检测到全局命令时优先全局命令） */
  command: string;
  /** 内置脚本调用命令 */
  builtinCommand: string;
  /** 是否在 PATH 中检测到全局命令 */
  globalCommandDetected: boolean;
  /** Node.js 版本要求 */
  nodeRequirement: string;
  /** CLI 优先读取的 endpoint 文件路径 */
  endpointFile: string;
}

/** 浏览器扩展目录状态 */
export interface DownloadExtensionStatus {
  /** 扩展目录绝对路径 */
  directory: string;
  /** 扩展目录是否存在 */
  available: boolean;
}

/** 打开目录或设置的结果 */
export interface DownloadCliOpenResult {
  /** 是否执行成功 */
  ok: boolean;
}

/** 判断路径是否存在 */
export const pathExists = (target: string): boolean => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};

/** 读取内置 CLI 版本 */
const readDownloadCliVersion = (directory: string): string | null => {
  try {
    const raw = fs.readFileSync(path.join(directory, 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'version' in parsed) {
      const value = (parsed as { version?: unknown }).version;
      return typeof value === 'string' ? value : null;
    }
  } catch {
    // 版本读取失败不影响 CLI 可用性判断
  }
  return null;
};

/** 生成 CLI 调用命令 */
export const buildDownloadCliCommand = (scriptPath: string): string =>
  `node "${scriptPath.replace(/"/g, '\\"')}" list`;

/** 解析内置 CLI 目录 */
export const resolveDownloadCliDirectory = (
  options: {
    isPackaged?: boolean;
    resourcesPath?: string;
    repoRoot?: string;
  } = {},
): string => {
  const repoRoot = options.repoRoot ?? process.cwd();
  const packaged =
    options.isPackaged ??
    (typeof app.isPackaged === 'boolean' ? app.isPackaged : false);
  if (packaged) {
    const resourcesPath =
      options.resourcesPath ??
      process.resourcesPath ??
      path.join(repoRoot, 'resources');
    return path.join(resourcesPath, 'download-cli');
  }
  return path.join(repoRoot, 'tools', 'download-cli');
};

/**
 * 解析浏览器扩展目录
 * info 与 IDE Browser Relay 共用 userData 下的已安装副本：浏览器只需加载一次，
 * info 应用升级由 relay 原地改写同一目录，下载中心与 IDE 展示的路径保持一致。
 */
export const resolveDownloadExtensionDirectory = (
  options: {
    userDataDir?: string;
  } = {},
): string =>
  path.join(
    options.userDataDir ?? app.getPath('userData'),
    BROWSER_RELAY_EXTENSION_DIR_NAME,
  );

/**
 * 解析 Firefox 弹出式扩展目录
 * info Chromium 使用合并扩展；Firefox 不支持 side_panel，单独使用弹出式扩展目录
 */
export const resolveFirefoxDownloadExtensionDirectory = (
  options: {
    userDataDir?: string;
  } = {},
): string =>
  path.join(
    options.userDataDir ?? app.getPath('userData'),
    'browser-relay',
    'extension-firefox',
  );

/** 检查 PATH 中是否存在全局 CLI 命令 */
export const hasGlobalDownloadCliCommand = (
  options: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    exists?: (target: string) => boolean;
  } = {},
): boolean => {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.exists ?? pathExists;
  const names =
    platform === 'win32'
      ? [
          'yuna-download.cmd',
          'yuna-download.ps1',
          'yuna-download.exe',
          'yuna-download',
        ]
      : ['yuna-download'];
  const directories = (env.PATH ?? '')
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return directories.some((directory) =>
    names.some((name) => exists(path.join(directory, name))),
  );
};

/** 获取内置 CLI 状态 */
export const getDownloadCliStatus = (
  options: {
    userDataDir?: string;
    repoRoot?: string;
    isPackaged?: boolean;
    resourcesPath?: string;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
  } = {},
): DownloadCliStatus => {
  const directory = resolveDownloadCliDirectory(options);
  const scriptPath = path.join(directory, 'bin', 'yuna-download.js');
  const available = pathExists(scriptPath);
  const builtinCommand = buildDownloadCliCommand(scriptPath);
  const globalCommandDetected = hasGlobalDownloadCliCommand({
    platform: options.platform,
    env: options.env,
  });
  return {
    available,
    version: available ? readDownloadCliVersion(directory) : null,
    scriptPath: available ? scriptPath : null,
    command: globalCommandDetected ? 'yuna-download list' : builtinCommand,
    builtinCommand,
    globalCommandDetected,
    nodeRequirement: '>=22',
    endpointFile: resolveDownloadCliEndpointPath(
      options.userDataDir ?? app.getPath('userData'),
    ),
  };
};

/** 获取浏览器扩展目录状态 */
export const getDownloadExtensionStatus = (
  options: {
    userDataDir?: string;
  } = {},
): DownloadExtensionStatus => {
  const directory = resolveDownloadExtensionDirectory(options);
  return { directory, available: pathExists(directory) };
};

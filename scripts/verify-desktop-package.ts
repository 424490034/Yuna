import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { verifyPackageConfig } from './desktop-package/config';
import { verifyInstallerScript } from './desktop-package/installer';
import { verifyRuntimeIntegration } from './desktop-package/runtime';
import {
  read,
  readString,
  type DesktopPackageCheck,
  type DesktopPackageCheckOptions,
} from './desktop-package/types';

export type { DesktopPackageCheck, DesktopPackageCheckOptions };

/** 运行时源码相对路径 */
const RUNTIME_SOURCE_PATHS = {
  main: 'src/main/main.ts',
  appSettingsRuntime: 'src/main/utils/appSettings/runtime.ts',
  appSettingsConfig: 'src/main/utils/appSettings/config.ts',
  protocolRegistration: 'src/main/utils/aria2/core/ProtocolRegistration.ts',
  tray: 'src/main/utils/tray/index.tsx',
} as const;

/**
 * 读取源码，失败时返回空串以便产生明确失败项
 * @param rootDir 仓库根目录
 * @param relativePath 相对路径
 * @returns 源码文本
 */
const readSource = async (
  rootDir: string,
  relativePath: string,
): Promise<string> => {
  try {
    return await readFile(path.resolve(rootDir, relativePath), 'utf8');
  } catch {
    return '';
  }
};

/**
 * 校验桌面安装包配置
 * @param value package.json 解析结果
 * @param options 校验选项
 * @returns 检查结果
 */
export const verifyDesktopPackageConfig = (
  value: unknown,
  options: DesktopPackageCheckOptions = {},
): DesktopPackageCheck[] => verifyPackageConfig(value, options);

/**
 * 校验安装器脚本与运行时集成
 * @param rootDir 仓库根目录
 * @param packageValue package.json 解析结果
 * @returns 检查结果
 */
export const verifyDesktopPackageSources = async (
  rootDir: string,
  packageValue?: unknown,
): Promise<DesktopPackageCheck[]> => {
  const build = read(packageValue, 'build');
  const executableName =
    readString(read(read(build, 'win'), 'executableName')) || 'yuna';
  const includePath =
    readString(read(read(build, 'nsis'), 'include')) ||
    'assets/installer.nsh';
  const installerSource = await readSource(rootDir, includePath);
  const sources = {
    main: await readSource(rootDir, RUNTIME_SOURCE_PATHS.main),
    appSettingsRuntime: await readSource(
      rootDir,
      RUNTIME_SOURCE_PATHS.appSettingsRuntime,
    ),
    appSettingsConfig: await readSource(
      rootDir,
      RUNTIME_SOURCE_PATHS.appSettingsConfig,
    ),
    protocolRegistration: await readSource(
      rootDir,
      RUNTIME_SOURCE_PATHS.protocolRegistration,
    ),
    tray: await readSource(rootDir, RUNTIME_SOURCE_PATHS.tray),
  };
  return [
    ...verifyInstallerScript(installerSource, { executableName }),
    ...verifyRuntimeIntegration(sources),
  ];
};

/**
 * 读取并校验配置、安装器与运行时源码
 * @param configPath 配置路径
 * @param options 校验选项
 * @returns 检查结果
 */
export const verifyDesktopPackageFile = async (
  configPath: string,
  options: DesktopPackageCheckOptions = {},
): Promise<DesktopPackageCheck[]> => {
  const raw = await readFile(configPath, 'utf8');
  const value = JSON.parse(raw) as unknown;
  const rootDir =
    options.rootDir ?? path.dirname(path.resolve(configPath));
  return [
    ...verifyDesktopPackageConfig(value, { ...options, rootDir }),
    ...(await verifyDesktopPackageSources(rootDir, value)),
  ];
};

import { execFile } from 'node:child_process';
import { NATIVE_HOST_REGISTRY_KEYS } from './constants';
import type { NativeHostBrowser } from './types';

/** 注册表命令结果 */
interface RegistryCommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
}

/**
 * 构建注册表查询参数
 * @param browser 浏览器类型
 * @returns 命令参数
 */
export const buildRegistryQueryArgs = (browser: NativeHostBrowser): string[] => [
  'query',
  NATIVE_HOST_REGISTRY_KEYS[browser],
  '/ve',
];

/**
 * 构建注册表写入参数
 * @param browser 浏览器类型
 * @param manifestPath 清单路径
 * @returns 命令参数
 */
export const buildRegistryAddArgs = (
  browser: NativeHostBrowser,
  manifestPath: string,
): string[] => [
  'add',
  NATIVE_HOST_REGISTRY_KEYS[browser],
  '/ve',
  '/t',
  'REG_SZ',
  '/d',
  manifestPath,
  '/f',
];

/**
 * 构建注册表删除参数
 * @param browser 浏览器类型
 * @returns 命令参数
 */
export const buildRegistryDeleteArgs = (browser: NativeHostBrowser): string[] => [
  'delete',
  NATIVE_HOST_REGISTRY_KEYS[browser],
  '/f',
];

/**
 * 执行注册表命令
 * @param args 命令参数
 * @returns 执行结果
 */
const runRegistryCommand = (args: string[]): Promise<RegistryCommandResult> =>
  new Promise((resolve) => {
    execFile(
      'reg',
      args,
      { windowsHide: true, encoding: 'utf8' },
      (error, stdout) => {
        resolve({
          code: error ? 1 : 0,
          stdout: typeof stdout === 'string' ? stdout : '',
        });
      },
    );
  });

/**
 * 读取注册表登记的清单路径
 * @param browser 浏览器类型
 * @returns 清单路径
 */
export const readNativeHostRegistryPath = async (
  browser: NativeHostBrowser,
): Promise<string | null> => {
  if (process.platform !== 'win32') {
    return null;
  }
  const result = await runRegistryCommand(buildRegistryQueryArgs(browser));
  if (result.code !== 0) {
    return null;
  }
  const matched = /REG_SZ\s+(.+?)\s*$/m.exec(result.stdout);
  return matched ? matched[1].trim() : null;
};

/**
 * 写入注册表清单路径
 * @param browser 浏览器类型
 * @param manifestPath 清单路径
 * @returns 是否成功
 */
export const writeNativeHostRegistryPath = async (
  browser: NativeHostBrowser,
  manifestPath: string,
): Promise<boolean> => {
  if (process.platform !== 'win32') {
    return false;
  }
  const result = await runRegistryCommand(
    buildRegistryAddArgs(browser, manifestPath),
  );
  return result.code === 0;
};

/**
 * 删除注册表清单路径
 * @param browser 浏览器类型
 * @returns 是否成功
 */
export const deleteNativeHostRegistryPath = async (
  browser: NativeHostBrowser,
): Promise<boolean> => {
  if (process.platform !== 'win32') {
    return false;
  }
  const result = await runRegistryCommand(buildRegistryDeleteArgs(browser));
  return result.code === 0;
};

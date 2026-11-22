import { resolve } from 'node:path';
import path from 'path';
import { access, constants, existsSync, lstatSync } from 'node:fs';
import is from 'electron-is';
import { getElectronRuntime } from '../../electronRuntime';
import {
  APP_THEME,
  ENGINE_MAX_CONNECTION_PER_SERVER,
  IP_VERSION,
  IS_PORTABLE,
  PORTABLE_EXECUTABLE_DIR,
} from '../shared/constants';
import { engineBinMap, engineArchMap } from '../configs/engine';
import { resolveAria2CaCertPath } from './caCert';
import { aria2Logger } from '../../logger';
import { systemKeys, userKeys } from '../configs/configKeys';
import {
  isExplicitUserDataOverride,
  resolveUserDataDir,
} from '../../userDataPath';
import { camelCase, isEmpty, isFunction, kebabCase } from 'lodash';

// Headless 进程没有 Electron，桌面能力按需获取
const { app, nativeTheme, shell } =
  getElectronRuntime() as typeof import('electron');

// ============ 路径获取工具函数 ============

/** 显式 userData 接管缓存，避免每次路径读取重复解析 */
let explicitUserDataOverride: boolean | null = null;

/**
 * 判断当前进程是否由便携或调试配置接管 userData
 * @returns 是否接管
 */
const usesExplicitUserDataOverride = (): boolean => {
  if (explicitUserDataOverride !== null) {
    return explicitUserDataOverride;
  }
  try {
    explicitUserDataOverride = isExplicitUserDataOverride(
      resolveUserDataDir({
        env: process.env,
        argv: process.argv,
        isPackaged: app.isPackaged === true,
        cwd: process.cwd(),
        appData: app.getPath('appData'),
        execDir: path.dirname(process.execPath),
      }),
    );
  } catch {
    explicitUserDataOverride = false;
  }
  return explicitUserDataOverride;
};

/**
 * 获取用户数据目录路径
 * info 便携或调试目录已由启动引导写入 userData，下载配置必须跟随该目录
 * @returns 用户数据目录路径
 */
export const getUserDataPath = () => {
  if (usesExplicitUserDataOverride()) {
    return app.getPath('userData');
  }
  return IS_PORTABLE ? PORTABLE_EXECUTABLE_DIR : app.getPath('userData');
};

/**
 * 获取系统日志目录路径
 * @returns 系统日志目录路径
 */
export const getSystemLogPath = () => {
  return app.getPath('logs');
};

/**
 * 获取用户下载目录路径
 * @returns 用户下载目录路径
 */
export const getUserDownloadsPath = () => {
  return app.getPath('downloads');
};

/**
 * 获取配置文件基础路径
 * @returns 配置文件基础路径
 */
export const getConfigBasePath = () => {
  const path = getUserDataPath();
  return path;
};

/**
 * 获取下载会话文件路径
 * @returns 下载会话文件路径
 */
export const getSessionPath = () => {
  return resolve(getUserDataPath(), './download.session');
};

/**
 * 获取引擎进程ID文件路径
 * @returns 引擎进程ID文件路径
 */
export const getEnginePidPath = () => {
  return resolve(getUserDataPath(), './engine.pid');
};

/**
 * 获取DHT文件路径
 * @param protocol IP协议版本
 * @returns DHT文件路径
 */
export const getDhtPath = (protocol: number) => {
  const name = protocol === IP_VERSION.V6 ? 'dht6.dat' : 'dht.dat';
  return resolve(getUserDataPath(), `./${name}`);
};

// ============ 引擎相关工具函数 ============

/**
 * 获取引擎二进制文件名
 * @param platform 平台类型
 * @returns 引擎二进制文件名
 */
export const getEngineBin = (platform: keyof typeof engineBinMap) => {
  const result = engineBinMap[platform] || '';
  return result;
};

/**
 * 获取引擎架构标识
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns 引擎架构标识
 */
export const getEngineArch = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  if (!['darwin', 'win32', 'linux'].includes(platform)) {
    return '';
  }

  const result = engineArchMap[platform][arch];
  return result;
};

/**
 * 获取开发环境引擎路径
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns 开发环境引擎路径
 */
export const getDevEnginePath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  const ah = getEngineArch(platform, arch);
  const result = path.join(
    app.getAppPath(),
    `./assets/aria2/${platform}/${ah}/engine`,
  );
  return result;
};

/**
 * 获取生产环境引擎路径
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns 生产环境引擎路径
 */
export const getProdEnginePath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  const ah = getEngineArch(platform, arch);
  const result = path.join(
    app.getAppPath(),
    `../assets/aria2/${platform}/${ah}/engine`,
  );
  return result;
};

/**
 * 获取引擎路径（根据环境自动选择开发或生产路径）
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns 引擎路径
 */
export const getEnginePath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  return is.dev()
    ? getDevEnginePath(platform, arch) // 开发环境路径
    : getProdEnginePath(platform, arch);
};

/**
 * 获取Aria2二进制文件路径
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns Aria2二进制文件路径
 */
export const getAria2BinPath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  const base = getEnginePath(platform, arch);
  const binName = getEngineBin(platform);
  const result = resolve(base, `./${binName}`);
  return result;
};

/**
 * 获取Aria2配置文件路径
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns Aria2配置文件路径
 */
export const getAria2ConfPath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  const base = getEnginePath(platform, arch);
  return resolve(base, './aria2.conf');
};

/**
 * 获取 Aria2 CA 证书链路径
 * 统一证书链与引擎目录同级，开发和生产路径保持一致
 * @param platform 平台类型
 * @param arch 架构类型
 * @returns CA 证书链路径
 */
export const getAria2CaCertPath = (
  platform: keyof typeof engineArchMap,
  arch: keyof (typeof engineArchMap)[keyof typeof engineArchMap],
) => {
  const base = getEnginePath(platform, arch);
  return resolveAria2CaCertPath(base);
};

/**
 * 将配置对象转换为命令行参数数组
 * @param config 配置对象
 * @returns 命令行参数数组
 */
export const transformConfig = (config: Record<string, unknown>) => {
  const result = [];
  for (const [k, v] of Object.entries(config)) {
    if (v !== '') {
      result.push(`--${k}=${v}`); // 转换为--key=value格式
    }
  }
  return result;
};

/**
 * 检查应用是否在DMG镜像中运行
 * @returns 是否在DMG镜像中运行
 */
export const isRunningInDmg = () => {
  if (!is.macOS() || is.dev()) {
    return false;
  }
  const appPath = app.getAppPath();
  const result = appPath.startsWith('/Volumes/'); // DMG挂载路径通常以/Volumes/开头
  return result;
};

/**
 * 将应用移动到Applications文件夹
 * @param errorMsg 错误消息
 * @returns Promise<boolean>
 */
export const moveAppToApplicationsFolder = (errorMsg = '') => {
  return new Promise((resolve, reject) => {
    try {
      const result = app.moveToApplicationsFolder();
      if (result) {
        resolve(result);
      } else {
        reject(new Error(errorMsg));
      }
    } catch (err) {
      reject(err);
    }
  });
};

/**
 * 分割命令行参数
 * @param argv 命令行参数数组
 * @returns 分割后的参数对象，包含普通参数和额外参数
 */
export const splitArgv = (argv: string[]) => {
  const args = [];
  const extra: { [key: string]: string } = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const kv = arg.split('=');
      const key = kv[0];
      const value = kv[1] || '1'; // 默认值为'1'
      extra[key] = value;
      continue;
    }
    args.push(arg);
  }
  return { args, extra };
};

/**
 * 解析命令行参数为URL
 * @param argv 命令行参数数组
 * @returns URL字符串或undefined
 */
export const parseArgvAsUrl = (argv: string[]) => {
  const arg = argv[1];
  if (!arg) {
    return;
  }

  if (checkIsSupportedSchema(arg)) {
    return arg;
  }
};

/**
 * 检查URL是否为支持的协议
 * @param url URL字符串
 * @returns 是否为支持的协议
 */
export const checkIsSupportedSchema = (url = '') => {
  const str = url.toLowerCase();
  if (
    str.startsWith('ftp:') || // FTP协议
    str.startsWith('http:') || // HTTP协议
    str.startsWith('https:') || // HTTPS协议
    str.startsWith('magnet:') || // 磁力链接
    str.startsWith('thunder:') || // 迅雷链接
    str.startsWith('mo:') || // MO协议
    str.startsWith('motrix:') // Motrix协议
  ) {
    return true;
  } else {
    return false;
  }
};

/**
 * 检查路径是否为目录
 * @param path 文件路径
 * @returns 是否为目录
 */
export const isDirectory = (path: string) => {
  return existsSync(path) && lstatSync(path).isDirectory();
};

/**
 * 解析命令行参数为文件路径
 * @param argv 命令行参数数组
 * @returns 文件路径或undefined
 */
export const parseArgvAsFile = (argv: string[]) => {
  let arg = argv[1];
  if (!arg || isDirectory(arg)) {
    return;
  }

  if (is.linux()) {
    arg = arg.replace('file://', ''); // Linux下移除file://前缀
  }
  return arg;
};

/**
 * 获取每个服务器的最大连接数
 * @returns 最大连接数
 */
export const getMaxConnectionPerServer = () => {
  return ENGINE_MAX_CONNECTION_PER_SERVER;
};

/**
 * 获取系统主题
 * @returns 系统主题（亮色或暗色）
 */
export const getSystemTheme = () => {
  let result = APP_THEME.LIGHT;
  result = nativeTheme.shouldUseDarkColors ? APP_THEME.DARK : APP_THEME.LIGHT;
  return result;
};

/**
 * 将ArrayBuffer转换为Buffer
 * @param arrayBuffer ArrayBuffer对象
 * @returns Buffer对象
 */
export const convertArrayBufferToBuffer = (arrayBuffer: ArrayBuffer) => {
  const buffer = Buffer.alloc(arrayBuffer.byteLength);
  const view = new Uint8Array(arrayBuffer);
  for (let i = 0; i < buffer.length; ++i) {
    buffer[i] = view[i];
  }
  return buffer;
};

/**
 * 在文件管理器中显示指定文件或文件夹
 * @param fullPath 文件或文件夹的完整路径
 */
export const showItemInFolder = (fullPath: string) => {
  if (!fullPath) {
    return;
  }

  fullPath = resolve(fullPath);
  access(fullPath, constants.F_OK, (err) => {
    if (err) {
      aria2Logger.warn(
        `[Yuna-Aria2] ${fullPath} ${err ? 'does not exist' : 'exists'}`,
      );
      return;
    }

    shell.showItemInFolder(fullPath); // 调用系统文件管理器显示文件
  });
};

/**
 * 分离配置选项为用户配置、系统配置和其他配置
 * @param options 配置选项对象
 * @returns 分离后的配置对象
 */
export const separateConfig = (options: Record<string, unknown>) => {
  // 用户配置
  const user: Record<string, unknown> = {};
  // 系统配置
  const system: Record<string, unknown> = {};
  // 其他配置
  const others: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(options)) {
    if (userKeys.indexOf(k) !== -1) {
      user[k] = v; // 用户配置项
    } else if (systemKeys.indexOf(k) !== -1) {
      system[k] = v; // 系统配置项
    } else {
      others[k] = v; // 其他配置项
    }
  }
  return {
    user,
    system,
    others,
  };
};

/**
 * 过滤数组中的undefined值
 * @param arr 包含undefined的数组
 * @returns 过滤后的数组
 */
export const compactUndefined = <T>(arr: (T | undefined)[] = []): T[] => {
  return arr.filter((item): item is T => item !== undefined);
};

/**
 * 格式化配置选项供引擎使用
 * @param options 配置选项对象
 * @returns 格式化后的配置对象
 */
export const formatOptionsForEngine = (
  options: Record<string, string | boolean | unknown> = {},
) => {
  const result: Record<string, string> = {};

  Object.keys(options).forEach((key) => {
    const kebabCaseKey = kebabCase(key); // 转换为kebab-case格式
    if (Array.isArray(options[key])) {
      result[kebabCaseKey] = options[key].join('\n'); // 数组用换行符连接
    } else {
      result[kebabCaseKey] = `${options[key]}`; // 转换为字符串
    }
  });

  return result;
};

/**
 * 合并任务结果数组
 * @param response multicall 响应结果（每个子调用结果包在单元素数组中）
 * @returns 扁平化后的一维数组
 */
export const mergeTaskResult = <T = unknown>(response: unknown[] = []): T[] => {
  // 逐个解包 multicall 的单元素结果包装，避免把空结果当成任务对象
  const result: unknown[] = [];
  response.forEach((item) => {
    const value = Array.isArray(item) && item.length === 1 ? item[0] : item;
    if (Array.isArray(value)) {
      result.push(...value);
    } else if (value !== null && value !== undefined) {
      result.push(value);
    }
  });

  return result as T[];
};

// ============ 对象键名转换工具函数 ============

// 定义基础类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StringKeyObject = Record<string, any>;
type CaseConverter = (key: string) => string;

/**
 * 将对象的键名转换为驼峰命名格式
 * @param obj 源对象
 * @returns 键名转换后的对象
 */
export const changeKeysToCamelCase = <T extends StringKeyObject>(
  obj: T,
): StringKeyObject => {
  return changeKeysCase(obj, camelCase as CaseConverter);
};

/**
 * 通用的对象键名转换函数
 * @param obj 源对象
 * @param caseConverter 键名转换函数
 * @returns 键名转换后的对象
 */
export const changeKeysCase = <T extends StringKeyObject>(
  obj: T,
  caseConverter: CaseConverter,
): StringKeyObject => {
  const result: StringKeyObject = {};

  if (isEmpty(obj) || !isFunction(caseConverter)) {
    return result;
  }

  Object.entries(obj).forEach(([key, value]) => {
    const convertedKey = caseConverter(key); // 转换键名
    result[convertedKey] = value;
  });

  return result;
};

/**
 * 将对象的键名转换为kebab-case格式
 * @param obj 源对象
 * @returns 键名转换后的对象
 */
export const changeKeysToKebabCase = <T extends StringKeyObject>(
  obj: T,
): StringKeyObject => {
  return changeKeysCase(obj, kebabCase as CaseConverter);
};

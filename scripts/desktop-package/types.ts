/** 单项校验结果 */
export interface DesktopPackageCheck {
  /** 检查标识 */
  id: string;
  /** 是否通过 */
  ok: boolean;
  /** 说明 */
  detail: string;
  /** 是否因环境不适用而跳过 */
  skipped?: boolean;
}

/** 安装包配置校验选项 */
export interface DesktopPackageCheckOptions {
  /** 仓库根目录，用于校验引用文件是否存在 */
  rootDir?: string;
}

/** 安装器脚本校验选项 */
export interface InstallerScriptCheckOptions {
  /** Windows 可执行文件名（不含扩展名） */
  executableName: string;
}

/** 桌面运行时源码集合 */
export interface DesktopRuntimeSources {
  /** 主进程入口 */
  main: string;
  /** 应用设置运行时 */
  appSettingsRuntime: string;
  /** 应用设置默认值与键 */
  appSettingsConfig: string;
  /** 协议注册适配器 */
  protocolRegistration: string;
  /** 托盘入口 */
  tray: string;
}

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 普通对象或 null
 */
export const asRecord = (
  value: unknown,
): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/**
 * 读取对象字段
 * @param value 原始值
 * @param key 字段名
 * @returns 字段值
 */
export const read = (value: unknown, key: string): unknown =>
  asRecord(value)?.[key];

/**
 * 读取字符串
 * @param value 原始值
 * @returns 字符串或空串
 */
export const readString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/**
 * 读取对象数组
 * @param value 原始值
 * @returns 对象数组
 */
export const readRecords = (
  value: unknown,
): Array<Record<string, unknown>> => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null);
};

/**
 * 读取字符串数组
 * @param value 原始值
 * @returns 字符串数组
 */
export const readStrings = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
};

/**
 * 返回源码中缺失的片段
 * @param source 源码文本
 * @param tokens 必需片段
 * @returns 缺失片段
 */
export const findMissingTokens = (
  source: string,
  tokens: readonly string[],
): string[] => tokens.filter((token) => !source.includes(token));

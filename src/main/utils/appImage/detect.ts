import path from 'node:path';

/** AppImage 运行时信息 */
export interface AppImageRuntimeInfo {
  /** 是否运行在 AppImage 中 */
  isAppImage: boolean;
  /** AppImage 文件路径 */
  appImagePath: string | null;
}

/** AppImage 启动器漂移原因 */
export type AppImageLauncherDriftReason =
  | 'not-appimage'
  | 'missing-launcher'
  | 'unreadable-launcher'
  | 'runtime-missing'
  | 'runtime-mismatch'
  | 'ok';

/** AppImage 启动器漂移检测结果 */
export interface AppImageLauncherDriftResult {
  /** 是否运行在 AppImage 中 */
  isAppImage: boolean;
  /** 启动器指向的运行时是否已失效 */
  drifted: boolean;
  /** 检测结论 */
  reason: AppImageLauncherDriftReason;
  /** 启动器记录的运行时路径 */
  launcherRuntimePath: string | null;
  /** 当前进程运行时路径 */
  currentRuntimePath: string | null;
}

/** 启动器漂移检测参数 */
export interface DetectAppImageLauncherDriftInput {
  /** 是否运行在 AppImage 中 */
  isAppImage: boolean;
  /** 启动器路径 */
  launcherPath: string;
  /** 启动器是否存在 */
  launcherExists: boolean;
  /** 读取启动器文本 */
  readLauncher: (target: string) => string | null;
  /** 当前进程运行时路径 */
  currentRuntimePath: string;
}

/** POSIX 绝对路径判断 */
const isPosixAbsolute = (value: string): boolean =>
  path.posix.isAbsolute(value);

/**
 * 判断文本是否包含控制字符
 * @param value 待检测文本
 * @returns 是否包含控制字符
 */
const hasControlCharacters = (value: string): boolean =>
  [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

/**
 * 校验 AppImage 路径是否可安全写入启动器
 * @param value AppImage 路径
 * @returns 是否安全
 */
export const isSafeAppImagePath = (value: string): boolean =>
  value.length > 0 && isPosixAbsolute(value) && !hasControlCharacters(value);

/**
 * 判断路径是否形如 AppImage 可执行文件
 * @param value 可执行路径
 * @returns 是否为 AppImage
 */
const looksLikeAppImage = (value: string | undefined): value is string =>
  typeof value === 'string' && /\.appimage$/i.test(value.trim());

/**
 * 读取环境变量或可执行路径中的 AppImage 路径
 * @param env 环境变量
 * @param execPath 可执行文件路径
 * @param argv0 启动参数零位
 * @returns AppImage 路径
 */
export const resolveAppImagePath = (
  env: NodeJS.ProcessEnv = process.env,
  execPath?: string,
  argv0?: string,
): string | null => {
  const value = env.APPIMAGE?.trim();
  if (value) {
    return value;
  }
  if (looksLikeAppImage(execPath)) {
    return execPath.trim();
  }
  if (looksLikeAppImage(argv0)) {
    return argv0.trim();
  }
  return null;
};

/**
 * 检测当前是否运行在 AppImage 中
 * @param options 平台与环境变量
 * @returns AppImage 运行时信息
 */
export const detectAppImageRuntime = (
  options: {
    /** 目标平台 */
    platform?: NodeJS.Platform;
    /** 环境变量 */
    env?: NodeJS.ProcessEnv;
    /** 可执行文件路径 */
    execPath?: string;
    /** 启动参数零位 */
    argv0?: string;
  } = {},
): AppImageRuntimeInfo => {
  const platform = options.platform ?? process.platform;
  const appImagePath = resolveAppImagePath(
    options.env ?? process.env,
    options.execPath,
    options.argv0,
  );
  if (
    platform !== 'linux' ||
    appImagePath === null ||
    !isSafeAppImagePath(appImagePath)
  ) {
    return { isAppImage: false, appImagePath: null };
  }
  return { isAppImage: true, appImagePath };
};

/**
 * 从 shell 启动器提取运行时路径
 * @param content 启动器文本
 * @returns 运行时路径
 */
export const extractLauncherRuntimePath = (content: string): string | null => {
  const matched = /^exec\s+"([^"]+)"/m.exec(content);
  return matched ? matched[1] : null;
};

/**
 * 检测 AppImage 挂载路径变化是否导致启动器失效
 * @param input 检测参数
 * @returns 检测结果
 */
export const detectAppImageLauncherDrift = (
  input: DetectAppImageLauncherDriftInput,
): AppImageLauncherDriftResult => {
  const base: AppImageLauncherDriftResult = {
    isAppImage: input.isAppImage,
    drifted: false,
    reason: 'not-appimage',
    launcherRuntimePath: null,
    currentRuntimePath: input.isAppImage ? input.currentRuntimePath : null,
  };
  if (!input.isAppImage) {
    return base;
  }
  if (!input.launcherExists) {
    return { ...base, reason: 'missing-launcher' };
  }
  const content = input.readLauncher(input.launcherPath);
  if (content === null) {
    return { ...base, drifted: true, reason: 'unreadable-launcher' };
  }
  const launcherRuntimePath = extractLauncherRuntimePath(content);
  if (!launcherRuntimePath) {
    return { ...base, drifted: true, reason: 'runtime-missing' };
  }
  const drifted = launcherRuntimePath !== input.currentRuntimePath;
  return {
    ...base,
    drifted,
    reason: drifted ? 'runtime-mismatch' : 'ok',
    launcherRuntimePath,
  };
};

/** AppImage 启动器失效提示 */
export const APPIMAGE_LAUNCHER_DRIFT_WARNING =
  'AppImage 挂载路径已变化，原生消息主机启动器已失效，请重新安装原生消息主机以重写启动器。';

/**
 * 读取启动器文本
 * @param target 启动器路径
 * @param readText 文件读取函数
 * @returns 启动器文本
 */
export const readLauncherText = (
  target: string,
  readText: (filePath: string) => string,
): string | null => {
  try {
    return readText(target);
  } catch {
    return null;
  }
};

import {
  resolveFfmpegRuntime,
  type FfmpegBinarySource,
  type FfmpegRuntime,
} from '../node/ffmpegResolver';

/** FFmpeg 自动安装结果 */
export interface MediaFfmpegInstallResult {
  /** 当前是否已可用 */
  available: boolean;
  /** 是否已启动后台安装 */
  started: boolean;
  /** 二进制来源 */
  source: FfmpegBinarySource;
  /** ffmpeg 路径 */
  ffmpegPath: string | null;
  /** ffprobe 路径 */
  ffprobePath: string | null;
  /** 面向用户的提示 */
  message: string;
}

/** FFmpeg 自动安装依赖 */
export interface MediaFfmpegInstallDeps {
  /** 解析当前运行时 */
  resolveRuntime: () => FfmpegRuntime;
  /** 启动转换内核引擎安装 */
  startEngineInstall: (engineId: string) => void | Promise<void>;
  /** 当前平台 */
  platform: NodeJS.Platform;
  /** 当前架构 */
  arch: string;
}

/**
 * 判断平台是否支持通过转换内核自动安装 FFmpeg
 * @param platform 平台
 * @param arch 架构
 * @returns 是否支持
 */
export const isMediaFfmpegInstallSupported = (
  platform: NodeJS.Platform,
  arch: string,
): boolean => {
  if (platform === 'win32') {
    return arch === 'x64';
  }
  if (platform === 'darwin' || platform === 'linux') {
    return arch === 'x64' || arch === 'arm64';
  }
  return false;
};

/**
 * 平台不支持时的明确提示
 * @returns 错误信息
 */
const unsupportedMessage = (): string =>
  '当前平台不支持自动安装 FFmpeg，请手动安装并设置 YUNA_FFMPEG_PATH';

/**
 * 启动转换内核的 FFmpeg 引擎安装
 * @param engineId 引擎标识
 */
const startEngineInstall = async (engineId: string): Promise<void> => {
  const { startFileeEngineInstall } = await import('../filee/EngineManager');
  startFileeEngineInstall(engineId);
};

/**
 * 检测并按需安装 FFmpeg
 * 已存在任意来源（环境变量/转换内核/内置资源/系统 PATH）时直接返回
 * @param overrides 依赖覆盖
 * @returns 安装结果
 */
export const installMediaFfmpeg = async (
  overrides: Partial<MediaFfmpegInstallDeps> = {},
): Promise<MediaFfmpegInstallResult> => {
  const deps: MediaFfmpegInstallDeps = {
    resolveRuntime: resolveFfmpegRuntime,
    startEngineInstall,
    platform: process.platform,
    arch: process.arch,
    ...overrides,
  };
  const runtime = deps.resolveRuntime();
  if (runtime.available) {
    return {
      available: true,
      started: false,
      source: runtime.source,
      ffmpegPath: runtime.ffmpegPath,
      ffprobePath: runtime.ffprobePath,
      message: '已检测到可用的 FFmpeg，无需安装',
    };
  }
  if (!isMediaFfmpegInstallSupported(deps.platform, deps.arch)) {
    throw new Error(unsupportedMessage());
  }
  try {
    await deps.startEngineInstall('ffmpeg');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`FFmpeg 自动安装启动失败：${detail}`);
  }
  const next = deps.resolveRuntime();
  return {
    available: next.available,
    started: true,
    source: next.source,
    ffmpegPath: next.ffmpegPath,
    ffprobePath: next.ffprobePath,
    message: '已开始后台安装 FFmpeg，完成后会自动刷新状态',
  };
};

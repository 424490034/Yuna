import {
  resolveFfmpegRuntime,
  type FfmpegBinarySource,
  type FfmpegRuntime,
} from '../node/ffmpegResolver';
import {
  verifyFfmpegBinaries,
  type FfmpegBinariesVerification,
  type VerifyFfmpegBinariesParams,
} from '../node/ffmpegVerification';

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
  /** 安装前后校验结果（未完成校验时为 null） */
  verification: FfmpegBinariesVerification | null;
}

/** FFmpeg 自动安装依赖 */
export interface MediaFfmpegInstallDeps {
  /** 解析当前运行时 */
  resolveRuntime: () => FfmpegRuntime;
  /** 启动转换内核引擎安装 */
  startEngineInstall: (engineId: string) => void | Promise<void>;
  /** 移除引擎（校验失败回滚） */
  removeEngine: (engineId: string) => Promise<void>;
  /** 校验运行时二进制 */
  verifyRuntime: (
    params: VerifyFfmpegBinariesParams,
  ) => Promise<FfmpegBinariesVerification>;
  /** 当前平台 */
  platform: NodeJS.Platform;
  /** 当前架构 */
  arch: string;
  /** 环境变量 */
  env: NodeJS.ProcessEnv;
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
 * 移除转换内核引擎（回滚）
 * @param engineId 引擎标识
 */
const removeEngine = async (engineId: string): Promise<void> => {
  const { removeFileeEngine } = await import('../filee/EngineManager');
  await removeFileeEngine(engineId);
};

/**
 * 构造校验失败错误
 * @param verification 校验结果
 * @param rollback 回滚信息
 * @returns 错误
 */
const buildVerificationError = (
  verification: FfmpegBinariesVerification,
  rollback?: { rolledBack: boolean; error?: string },
): Error => {
  if (!rollback) {
    return new Error(verification.message);
  }
  const suffix = rollback.rolledBack
    ? '，已回滚安装'
    : `，回滚失败${rollback.error ? `：${rollback.error}` : ''}`;
  return new Error(`${verification.message}${suffix}`);
};

/**
 * 校验并生成可用状态提示
 * @param verification 校验结果
 * @param prefix 提示前缀
 * @returns 提示
 */
const describeVerification = (
  verification: FfmpegBinariesVerification,
  prefix: string,
): string => {
  if (verification.status === 'verified') {
    return `${prefix}，校验通过`;
  }
  // info 功能探测通过时明确告知，避免与完全未校验混淆
  const probed = [verification.ffmpeg, verification.ffprobe].some(
    (item) => item?.functionalProbeChecked === true,
  );
  return probed
    ? `${prefix}，功能探测通过，但未提供摘要或签名，未执行完整性校验`
    : `${prefix}，但未提供摘要或签名，未校验`;
};

/**
 * 检测并按需安装 FFmpeg
 * 已存在任意来源（环境变量/转换内核/内置资源/系统 PATH）时先校验再返回
 * @param overrides 依赖覆盖
 * @returns 安装结果
 */
export const installMediaFfmpeg = async (
  overrides: Partial<MediaFfmpegInstallDeps> = {},
): Promise<MediaFfmpegInstallResult> => {
  const deps: MediaFfmpegInstallDeps = {
    resolveRuntime: resolveFfmpegRuntime,
    startEngineInstall,
    removeEngine,
    verifyRuntime: verifyFfmpegBinaries,
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    ...overrides,
  };
  const runtime = deps.resolveRuntime();
  if (runtime.available) {
    const verification = await deps.verifyRuntime({
      runtime,
      platform: deps.platform,
      env: deps.env,
      functionalProbe: true,
    });
    if (verification.status === 'failed') {
      throw buildVerificationError(verification);
    }
    return {
      available: true,
      started: false,
      source: runtime.source,
      ffmpegPath: runtime.ffmpegPath,
      ffprobePath: runtime.ffprobePath,
      message: describeVerification(verification, '已检测到可用的 FFmpeg'),
      verification,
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
  if (!next.available) {
    return {
      available: false,
      started: true,
      source: next.source,
      ffmpegPath: next.ffmpegPath,
      ffprobePath: next.ffprobePath,
      message: '已开始后台安装 FFmpeg，完成后会自动刷新状态并执行校验',
      verification: null,
    };
  }
  const verification = await deps.verifyRuntime({
    runtime: next,
    platform: deps.platform,
    env: deps.env,
    functionalProbe: true,
  });
  if (verification.status === 'failed') {
    let rolledBack = false;
    let rollbackError: string | undefined;
    if (next.source === 'filee-engine') {
      try {
        await deps.removeEngine('ffmpeg');
        rolledBack = true;
      } catch (error) {
        rollbackError = error instanceof Error ? error.message : String(error);
      }
    }
    throw buildVerificationError(verification, { rolledBack, error: rollbackError });
  }
  return {
    available: true,
    started: true,
    source: next.source,
    ffmpegPath: next.ffmpegPath,
    ffprobePath: next.ffprobePath,
    message: describeVerification(verification, 'FFmpeg 已安装'),
    verification,
  };
};

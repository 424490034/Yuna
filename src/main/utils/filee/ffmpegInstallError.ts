// info FFmpeg 引擎安装/校验错误共享状态
// info 供安装流程与媒体工具状态接口共同读取，避免把 electron 依赖带进状态查询

/** 最近一次 FFmpeg 安装或校验错误 */
let lastFfmpegInstallError: string | null = null;

/**
 * 记录 FFmpeg 安装/校验错误
 * @param message 错误信息
 */
export const setFfmpegInstallError = (message: string): void => {
  lastFfmpegInstallError = message;
};

/** 清除 FFmpeg 安装/校验错误 */
export const clearFfmpegInstallError = (): void => {
  lastFfmpegInstallError = null;
};

/** 读取最近一次 FFmpeg 安装/校验错误 */
export const getFfmpegInstallError = (): string | null =>
  lastFfmpegInstallError;
